import {
  AvailabilitySlot,
  DeliveryMode,
  ExchangeType,
  LiveSession,
  Rating,
  SkillListing,
  SkillTier,
  User,
  ValuationBreakdown,
} from '../models';
import { LngLat, publicLocation } from '../models/User';
import { NotFoundError } from '../utils/errors';
import { haversineKm, normalizePlaceName } from '../utils/geo';
import { round2 } from '../utils/math';
import {
  CreditEngineService,
  calculateCreditValuation,
  getTierMultiplier,
} from './CreditEngineService';
import { computeEffectiveReputation } from './ReputationEngineService';

export const MATCH_WEIGHTS = {
  SKILL_MAX: 30,
  SKILL_CATEGORY: 21,
  SKILL_TAG_MAX: 9,
  SKILL_NEUTRAL_DISCOVERY: 13,
  RECIPROCAL_MAX: 20,
  RECIPROCAL_CATEGORY: 16,
  RECIPROCAL_TAG: 4,
  PROXIMITY_MAX: 15,
  PROXIMITY_REMOTE: 15,
  PROXIMITY_NEAR: 15,
  PROXIMITY_CITY: 10,
  PROXIMITY_NEUTRAL: 8,
  PROXIMITY_NEAR_KM: 2,
  PROXIMITY_CITY_KM: 10,
  AVAILABILITY_MAX: 12,
  AVAILABILITY_TWO_SLOTS: 10,
  AVAILABILITY_ONE_SLOT: 6,
  AVAILABILITY_SERVICE_DEFAULT: 10,
  REPUTATION_MAX: 13,
  AFFORDABILITY_MAX: 10,
} as const;

export interface MatchScoreBreakdown {
  skill_match: number;
  reciprocal_bonus: number;
  mode_proximity_fit: number;
  availability_fit: number;
  reputation_pts: number;
  affordability_fit: number;
}

export interface MatchLocationInput {
  city?: string;
  neighborhood?: string;
  coordinates?: LngLat | null;
}

export interface MatchScoringInput {
  listingTitle: string;
  listingDescription: string;
  listingCategoryId: string;
  listingCategoryName: string;
  listingExchangeType: ExchangeType;
  /** Defaults to ONLINE so listings created before delivery_mode stay remote-friendly. */
  listingDeliveryMode?: DeliveryMode;
  providerUsername: string;
  providerLocation?: MatchLocationInput;
  callerLocation?: MatchLocationInput;
  callerMaxDistanceKm?: number | null;
  providerWantedCategoryIds: string[];
  providerWantedTags: string[];
  providerReputationScore: number;
  providerReputationConfidence: number;
  providerRatingsCount: number;
  callerWantedCategoryIds: string[];
  callerWantedTags: string[];
  callerOfferedCategoryIds: string[];
  callerOfferedText: string;
  callerAvailableBalance: number;
  listingCreditCost: number;
  compatibleSlotsCount: number;
}

export interface MatchScoringResult {
  match_score: number;
  is_reciprocal: boolean;
  /** In-person listing is farther than the caller's max_distance_km. */
  proximity_excluded: boolean;
  score_breakdown: MatchScoreBreakdown;
  match_reasons: string[];
}

function hasLocationSignal(location?: MatchLocationInput): boolean {
  if (!location) return false;
  if (location.coordinates && location.coordinates.length === 2) return true;
  return Boolean(normalizePlaceName(location.city) || normalizePlaceName(location.neighborhood));
}

export function scoreModeAndProximity(input: {
  deliveryMode: DeliveryMode;
  caller?: MatchLocationInput;
  provider?: MatchLocationInput;
  maxDistanceKm?: number | null;
}): { points: number; excluded: boolean; reason: string | null } {
  const mode = input.deliveryMode ?? 'ONLINE';
  // Online-capable listings always take the full band so remote users are never penalized.
  if (mode === 'ONLINE' || mode === 'EITHER') {
    return {
      points: MATCH_WEIGHTS.PROXIMITY_REMOTE,
      excluded: false,
      reason: mode === 'EITHER' ? 'Available online or in person' : 'Available online',
    };
  }

  if (!hasLocationSignal(input.caller) || !hasLocationSignal(input.provider)) {
    return {
      points: MATCH_WEIGHTS.PROXIMITY_NEUTRAL,
      excluded: false,
      reason: 'Location not set, so proximity stays neutral',
    };
  }

  const callerCity = normalizePlaceName(input.caller?.city);
  const providerCity = normalizePlaceName(input.provider?.city);
  const callerNeighborhood = normalizePlaceName(input.caller?.neighborhood);
  const providerNeighborhood = normalizePlaceName(input.provider?.neighborhood);
  const sameCity = Boolean(callerCity) && callerCity === providerCity;
  const sameNeighborhood =
    sameCity && Boolean(callerNeighborhood) && callerNeighborhood === providerNeighborhood;

  const callerCoords = input.caller?.coordinates;
  const providerCoords = input.provider?.coordinates;
  const distanceKm =
    callerCoords && providerCoords && callerCoords.length === 2 && providerCoords.length === 2
      ? haversineKm(callerCoords, providerCoords)
      : null;

  const maxKm = input.maxDistanceKm;
  if (maxKm != null && maxKm > 0 && distanceKm != null && distanceKm > maxKm) {
    return { points: 0, excluded: true, reason: null };
  }

  if (sameNeighborhood || (distanceKm != null && distanceKm <= MATCH_WEIGHTS.PROXIMITY_NEAR_KM)) {
    const place = input.provider?.neighborhood?.trim();
    return {
      points: MATCH_WEIGHTS.PROXIMITY_NEAR,
      excluded: false,
      reason: place ? `In-person in ${place}` : 'In-person within 2 km',
    };
  }

  if (sameCity || (distanceKm != null && distanceKm <= MATCH_WEIGHTS.PROXIMITY_CITY_KM)) {
    const place = input.provider?.city?.trim();
    return {
      points: MATCH_WEIGHTS.PROXIMITY_CITY,
      excluded: false,
      reason: place ? `In-person in ${place}` : 'In-person within 10 km',
    };
  }

  return { points: 0, excluded: false, reason: null };
}

export function countCompatibleSlots(
  providerSlots: Array<{ start_time: Date | string; end_time: Date | string }>,
  callerBusyIntervals: Array<{ startMs: number; endMs: number }>
): number {
  let count = 0;
  for (const slot of providerSlots) {
    const sStart = new Date(slot.start_time).getTime();
    const sEnd = new Date(slot.end_time).getTime();
    const conflicts = callerBusyIntervals.some(
      (busy) => busy.startMs < sEnd && busy.endMs > sStart
    );
    if (!conflicts) {
      count += 1;
    }
  }
  return count;
}

export function scoreMatchCandidate(input: MatchScoringInput): MatchScoringResult {
  const reasons: string[] = [];
  const listingText = `${input.listingTitle} ${input.listingDescription}`.toLowerCase();

  // 1. Skill & Interest Match (0-30)
  const hasCallerPrefs =
    input.callerWantedCategoryIds.length > 0 || input.callerWantedTags.length > 0;
  let skill_match = 0;

  if (!hasCallerPrefs) {
    skill_match = MATCH_WEIGHTS.SKILL_NEUTRAL_DISCOVERY;
  } else {
    if (input.callerWantedCategoryIds.includes(input.listingCategoryId)) {
      skill_match += MATCH_WEIGHTS.SKILL_CATEGORY;
      reasons.push(`Matches your interest in ${input.listingCategoryName}`);
    }

    const normalizedTags = input.callerWantedTags
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const matchedTags = normalizedTags.filter((tag) => listingText.includes(tag));
    if (matchedTags.length > 0) {
      const tagRatio = Math.min(1, matchedTags.length / Math.min(2, normalizedTags.length));
      skill_match += round2(MATCH_WEIGHTS.SKILL_TAG_MAX * tagRatio);
      reasons.push(`Keywords matched: ${matchedTags.slice(0, 3).join(', ')}`);
    }
  }

  // 2. Reciprocal Swap Bonus (0-20)
  let reciprocal_bonus = 0;
  const reciprocalCatIds = input.providerWantedCategoryIds.filter((id) =>
    input.callerOfferedCategoryIds.includes(id)
  );
  if (reciprocalCatIds.length > 0) {
    reciprocal_bonus += MATCH_WEIGHTS.RECIPROCAL_CATEGORY;
  }

  const reciprocalTagHits = input.providerWantedTags
    .map((t) => t.trim().toLowerCase())
    .filter((tag) => tag && input.callerOfferedText.includes(tag));
  if (reciprocalTagHits.length > 0) {
    reciprocal_bonus += MATCH_WEIGHTS.RECIPROCAL_TAG;
  }
  reciprocal_bonus = Math.min(MATCH_WEIGHTS.RECIPROCAL_MAX, reciprocal_bonus);
  const is_reciprocal = reciprocal_bonus > 0;

  if (is_reciprocal) {
    reasons.push(`Reciprocal swap: @${input.providerUsername} is looking for skills you offer`);
  }

  // 3. Mode & Proximity Fit (0-15). Online matches take the full band.
  const proximity = scoreModeAndProximity({
    deliveryMode: input.listingDeliveryMode ?? 'ONLINE',
    caller: input.callerLocation,
    provider: input.providerLocation,
    maxDistanceKm: input.callerMaxDistanceKm,
  });
  if (proximity.reason) {
    reasons.push(proximity.reason);
  }

  // 4. Availability Compatibility (0-12)
  let availability_fit = 0;
  if (input.listingExchangeType === 'SERVICE') {
    availability_fit = MATCH_WEIGHTS.AVAILABILITY_SERVICE_DEFAULT;
    reasons.push('Flexible async service task');
  } else {
    if (input.compatibleSlotsCount >= 3) {
      availability_fit = MATCH_WEIGHTS.AVAILABILITY_MAX;
    } else if (input.compatibleSlotsCount === 2) {
      availability_fit = MATCH_WEIGHTS.AVAILABILITY_TWO_SLOTS;
    } else if (input.compatibleSlotsCount === 1) {
      availability_fit = MATCH_WEIGHTS.AVAILABILITY_ONE_SLOT;
    }
    if (input.compatibleSlotsCount > 0) {
      reasons.push(
        `${input.compatibleSlotsCount} open time slot${input.compatibleSlotsCount === 1 ? '' : 's'} fit your schedule`
      );
    }
  }

  // 5. Confidence-Weighted Reputation (0-13)
  const normalizedRep = Math.max(0, Math.min(1, (input.providerReputationScore - 1) / 4));
  const confidenceWeight = 0.6 + 0.4 * Math.max(0, Math.min(1, input.providerReputationConfidence));
  const reputation_pts = round2(MATCH_WEIGHTS.REPUTATION_MAX * normalizedRep * confidenceWeight);
  if (input.providerReputationScore >= 4.0 && input.providerRatingsCount > 0) {
    reasons.push(
      `Highly rated (${input.providerReputationScore.toFixed(1)}★, ${input.providerRatingsCount} review${input.providerRatingsCount === 1 ? '' : 's'})`
    );
  }

  // 6. Affordability Fit (0-10)
  let affordability_fit = 0;
  if (input.listingCreditCost <= input.callerAvailableBalance * 0.5) {
    affordability_fit = MATCH_WEIGHTS.AFFORDABILITY_MAX;
    reasons.push(
      `Easily affordable (${input.listingCreditCost.toFixed(2)} CR vs ${input.callerAvailableBalance.toFixed(2)} CR balance)`
    );
  } else if (input.listingCreditCost <= input.callerAvailableBalance) {
    affordability_fit = 7;
    reasons.push(`Fits your credit balance (${input.listingCreditCost.toFixed(2)} CR)`);
  } else if (input.listingCreditCost <= input.callerAvailableBalance * 1.5) {
    affordability_fit = 3;
  }

  const match_score = round2(
    Math.min(
      100,
      skill_match +
        reciprocal_bonus +
        proximity.points +
        availability_fit +
        reputation_pts +
        affordability_fit
    )
  );

  return {
    match_score,
    is_reciprocal,
    proximity_excluded: proximity.excluded,
    score_breakdown: {
      skill_match: round2(skill_match),
      reciprocal_bonus: round2(reciprocal_bonus),
      mode_proximity_fit: round2(proximity.points),
      availability_fit: round2(availability_fit),
      reputation_pts,
      affordability_fit: round2(affordability_fit),
    },
    match_reasons: reasons,
  };
}

export interface MatchQueryOptions {
  exchange_type?: ExchangeType;
  min_rating?: number;
  only_affordable?: boolean;
  only_available?: boolean;
  only_reciprocal?: boolean;
  limit?: number;
}

export class MatchingEngineService {
  static async getRecommendationsForUser(userId: string, options: MatchQueryOptions = {}) {
    const caller = await User.findById(userId)
      .select('wallet matching_preferences is_active location')
      .lean();
    if (!caller || !caller.is_active) {
      throw new NotFoundError('User account not found or inactive.');
    }

    const prefs = caller.matching_preferences ?? {
      wanted_category_ids: [],
      wanted_tags: [],
      preferred_exchange_type: 'ANY',
      min_provider_rating: 1.0,
    };

    const effectiveExchangeType: ExchangeType | undefined =
      options.exchange_type ??
      (prefs.preferred_exchange_type !== 'ANY' ? prefs.preferred_exchange_type : undefined);
    const effectiveMinRating = options.min_rating ?? prefs.min_provider_rating ?? 1.0;
    const limit = Math.min(50, Math.max(1, options.limit ?? 20));

    const listingFilter: Record<string, unknown> = {
      is_active: true,
      user_id: { $ne: caller._id },
    };
    if (effectiveExchangeType) {
      listingFilter.exchange_type = effectiveExchangeType;
    }

    const now = new Date();
    const horizon = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    const [callerListings, callerScheduledSessions, candidateListings] = await Promise.all([
      SkillListing.find({ user_id: caller._id, is_active: true })
        .select('category_id title description')
        .lean(),
      LiveSession.find({
        $or: [{ teacher_id: caller._id }, { learner_id: caller._id }],
        status: 'SCHEDULED',
        scheduled_start: { $gte: new Date(now.getTime() - 8 * 60 * 60 * 1000), $lte: horizon },
      })
        .select('scheduled_start duration_minutes')
        .lean(),
      SkillListing.find(listingFilter)
        .populate(
          'user_id',
          'username avatar_url bio matching_preferences is_active location'
        )
        .populate('category_id', 'name base_skill_value description')
        .lean(),
    ]);

    const activeCandidates = candidateListings.filter((item) => {
      const provider = item.user_id as unknown as { is_active?: boolean } | null;
      const category = item.category_id as unknown as { _id?: unknown } | null;
      return Boolean(provider && provider.is_active !== false && category);
    });

    if (activeCandidates.length === 0) {
      return {
        total: 0,
        filters_applied: {
          exchange_type: effectiveExchangeType ?? 'ANY',
          min_rating: effectiveMinRating,
          only_affordable: Boolean(options.only_affordable),
          only_available: Boolean(options.only_available),
          only_reciprocal: Boolean(options.only_reciprocal),
        },
        matches: [],
      };
    }

    const providerIds = Array.from(
      new Set(
        activeCandidates.map((c) => {
          const p = c.user_id as unknown as { _id: { toString(): string } };
          return p._id.toString();
        })
      )
    );

    const demandPairs = activeCandidates.map((c) => {
      const cat = c.category_id as unknown as { _id: { toString(): string } };
      return { categoryId: cat._id.toString(), exchangeType: c.exchange_type };
    });

    // Batch fetch ratings, open slots, and demand factors (no N+1 queries)
    const [allRatings, allOpenSlots, demandMap] = await Promise.all([
      Rating.find({ ratee_id: { $in: providerIds } }).select('ratee_id score created_at').lean(),
      AvailabilitySlot.find({
        user_id: { $in: providerIds },
        is_booked: false,
        end_time: { $gt: now },
        start_time: { $lte: horizon },
      })
        .select('user_id start_time end_time')
        .lean(),
      CreditEngineService.getDemandFactorsBatch(demandPairs),
    ]);

    const ratingsByProvider = new Map<string, Array<{ score: number; created_at: Date }>>();
    for (const r of allRatings) {
      const key = r.ratee_id.toString();
      const arr = ratingsByProvider.get(key) ?? [];
      arr.push({ score: r.score, created_at: r.created_at });
      ratingsByProvider.set(key, arr);
    }

    const slotsByProvider = new Map<string, Array<{ start_time: Date; end_time: Date }>>();
    for (const s of allOpenSlots) {
      const key = s.user_id.toString();
      const arr = slotsByProvider.get(key) ?? [];
      arr.push({ start_time: s.start_time, end_time: s.end_time });
      slotsByProvider.set(key, arr);
    }

    const callerBusyIntervals = callerScheduledSessions.map((s) => {
      const startMs = new Date(s.scheduled_start).getTime();
      return { startMs, endMs: startMs + s.duration_minutes * 60_000 };
    });

    const callerWantedCategoryIds = (prefs.wanted_category_ids ?? []).map((id) => id.toString());
    const callerWantedTags = prefs.wanted_tags ?? [];
    const callerOfferedCategoryIds = Array.from(
      new Set(callerListings.map((l) => l.category_id.toString()))
    );
    const callerOfferedText = callerListings
      .map((l) => `${l.title} ${l.description}`)
      .join(' ')
      .toLowerCase();

    const scored = [];
    for (const item of activeCandidates) {
      const provider = item.user_id as unknown as {
        _id: { toString(): string };
        username: string;
        avatar_url: string;
        bio: string;
        matching_preferences?: {
          wanted_category_ids?: Array<{ toString(): string }>;
          wanted_tags?: string[];
        };
        location?: { city?: string; neighborhood?: string; coordinates?: LngLat };
      };
      const category = item.category_id as unknown as {
        _id: { toString(): string };
        name: string;
        base_skill_value: number;
      };

      const providerId = provider._id.toString();
      const categoryId = category._id.toString();
      const providerRatings = ratingsByProvider.get(providerId) ?? [];
      const freshRep = computeEffectiveReputation(providerRatings, now);

      if (freshRep.reputation_score < effectiveMinRating) {
        continue;
      }

      const demandFactor = demandMap.get(`${categoryId}:${item.exchange_type}`) ?? 1.0;
      const effectiveSkillValue = round2(
        category.base_skill_value * getTierMultiplier(item.tier_level as SkillTier)
      );
      const valuation: ValuationBreakdown = calculateCreditValuation(
        effectiveSkillValue,
        demandFactor,
        freshRep.reputation_factor,
        60
      );

      if (options.only_affordable && valuation.total_credits > caller.wallet.available_balance) {
        continue;
      }

      const compatibleSlotsCount =
        item.exchange_type === 'LIVE'
          ? countCompatibleSlots(slotsByProvider.get(providerId) ?? [], callerBusyIntervals)
          : 0;

      if (options.only_available && item.exchange_type === 'LIVE' && compatibleSlotsCount === 0) {
        continue;
      }

      const scoreResult = scoreMatchCandidate({
        listingTitle: item.title,
        listingDescription: item.description,
        listingCategoryId: categoryId,
        listingCategoryName: category.name,
        listingExchangeType: item.exchange_type,
        listingDeliveryMode: item.delivery_mode ?? 'ONLINE',
        providerUsername: provider.username,
        providerLocation: provider.location,
        callerLocation: caller.location,
        callerMaxDistanceKm: prefs.max_distance_km,
        providerWantedCategoryIds: (provider.matching_preferences?.wanted_category_ids ?? []).map(
          (id) => id.toString()
        ),
        providerWantedTags: provider.matching_preferences?.wanted_tags ?? [],
        providerReputationScore: freshRep.reputation_score,
        providerReputationConfidence: freshRep.confidence,
        providerRatingsCount: providerRatings.length,
        callerWantedCategoryIds,
        callerWantedTags,
        callerOfferedCategoryIds,
        callerOfferedText,
        callerAvailableBalance: caller.wallet.available_balance,
        listingCreditCost: valuation.total_credits,
        compatibleSlotsCount,
      });

      if (scoreResult.proximity_excluded) {
        continue;
      }

      if (options.only_reciprocal && !scoreResult.is_reciprocal) {
        continue;
      }

      const { proximity_excluded: _excluded, ...publicScore } = scoreResult;

      scored.push({
        listing: {
          _id: item._id,
          title: item.title,
          description: item.description,
          exchange_type: item.exchange_type,
          delivery_mode: item.delivery_mode ?? 'ONLINE',
          tier_level: item.tier_level,
          category: { _id: category._id, name: category.name },
        },
        provider: {
          _id: provider._id,
          username: provider.username,
          avatar_url: provider.avatar_url,
          bio: provider.bio,
          location: publicLocation(provider.location),
          reputation_score: freshRep.reputation_score,
          reputation_factor: freshRep.reputation_factor,
          reputation_confidence: freshRep.confidence,
          total_ratings: providerRatings.length,
        },
        valuation,
        compatible_slots_count: compatibleSlotsCount,
        ...publicScore,
      });
    }

    scored.sort((a, b) => {
      if (b.match_score !== a.match_score) return b.match_score - a.match_score;
      if (a.is_reciprocal !== b.is_reciprocal) return a.is_reciprocal ? -1 : 1;
      if (b.provider.reputation_score !== a.provider.reputation_score) {
        return b.provider.reputation_score - a.provider.reputation_score;
      }
      return a.valuation.total_credits - b.valuation.total_credits;
    });

    return {
      total: scored.length,
      filters_applied: {
        exchange_type: effectiveExchangeType ?? 'ANY',
        min_rating: effectiveMinRating,
        only_affordable: Boolean(options.only_affordable),
        only_available: Boolean(options.only_available),
        only_reciprocal: Boolean(options.only_reciprocal),
      },
      matches: scored.slice(0, limit),
    };
  }
}
