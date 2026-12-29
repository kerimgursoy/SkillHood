import { countCompatibleSlots, scoreMatchCandidate } from '../../src/services/MatchingEngineService';
import { haversineKm } from '../../src/utils/geo';

describe('MatchingEngineService (unit)', () => {
  test('scores a reciprocal, available, high-reputation, affordable match near 100', () => {
    const result = scoreMatchCandidate({
      listingTitle: 'Acoustic Guitar Basics',
      listingDescription: 'Learn chords, rhythm, and fingerpicking.',
      listingCategoryId: 'music',
      listingCategoryName: 'Music',
      listingExchangeType: 'LIVE',
      providerUsername: 'selin_k',
      providerWantedCategoryIds: ['prog'],
      providerWantedTags: ['typescript'],
      providerReputationScore: 4.8,
      providerReputationConfidence: 0.9,
      providerRatingsCount: 18,
      callerWantedCategoryIds: ['music'],
      callerWantedTags: ['guitar'],
      callerOfferedCategoryIds: ['prog'],
      callerOfferedText: 'typescript and react architecture mentoring',
      callerAvailableBalance: 100,
      listingCreditCost: 15,
      compatibleSlotsCount: 3,
    });

    expect(result.is_reciprocal).toBe(true);
    expect(result.proximity_excluded).toBe(false);
    expect(result.score_breakdown.skill_match).toBe(30);
    expect(result.score_breakdown.reciprocal_bonus).toBe(20);
    expect(result.score_breakdown.mode_proximity_fit).toBe(15);
    expect(result.score_breakdown.availability_fit).toBe(12);
    expect(result.score_breakdown.affordability_fit).toBe(10);
    expect(result.match_score).toBeGreaterThan(95);
    expect(result.match_reasons.length).toBeGreaterThanOrEqual(4);
  });

  test('reciprocal swap beats non-reciprocal listing with identical category match', () => {
    const base = {
      listingTitle: 'Guitar Chords',
      listingDescription: 'Beginner acoustic lessons.',
      listingCategoryId: 'music',
      listingCategoryName: 'Music',
      listingExchangeType: 'LIVE' as const,
      providerUsername: 'peer',
      providerReputationScore: 4.0,
      providerReputationConfidence: 0.5,
      providerRatingsCount: 2,
      callerWantedCategoryIds: ['music'],
      callerWantedTags: [],
      callerOfferedCategoryIds: ['prog'],
      callerOfferedText: 'nodejs api mentoring',
      callerAvailableBalance: 100,
      listingCreditCost: 20,
      compatibleSlotsCount: 2,
    };

    const reciprocal = scoreMatchCandidate({
      ...base,
      providerWantedCategoryIds: ['prog'],
      providerWantedTags: [],
    });
    const oneWay = scoreMatchCandidate({
      ...base,
      providerWantedCategoryIds: [],
      providerWantedTags: [],
    });

    expect(reciprocal.is_reciprocal).toBe(true);
    expect(oneWay.is_reciprocal).toBe(false);
    expect(reciprocal.match_score - oneWay.match_score).toBe(16);
  });

  test('confidence weighting favors proven high-rated providers over low-review newcomers', () => {
    const base = {
      listingTitle: 'Design Audit',
      listingDescription: 'UI review.',
      listingCategoryId: 'design',
      listingCategoryName: 'Design',
      listingExchangeType: 'SERVICE' as const,
      providerUsername: 'designer',
      providerWantedCategoryIds: [],
      providerWantedTags: [],
      providerReputationScore: 4.5,
      callerWantedCategoryIds: [],
      callerWantedTags: [],
      callerOfferedCategoryIds: [],
      callerOfferedText: '',
      callerAvailableBalance: 100,
      listingCreditCost: 20,
      compatibleSlotsCount: 0,
    };

    const proven = scoreMatchCandidate({
      ...base,
      providerReputationConfidence: 0.9,
      providerRatingsCount: 20,
    });
    const unproven = scoreMatchCandidate({
      ...base,
      providerReputationConfidence: 0.2,
      providerRatingsCount: 1,
    });

    expect(proven.score_breakdown.reputation_pts).toBeGreaterThan(
      unproven.score_breakdown.reputation_pts
    );
  });

  test('countCompatibleSlots excludes slots that overlap caller busy sessions', () => {
    const slot1Start = new Date('2027-02-01T10:00:00Z');
    const slot1End = new Date('2027-02-01T11:00:00Z');
    const slot2Start = new Date('2027-02-01T14:00:00Z');
    const slot2End = new Date('2027-02-01T15:00:00Z');

    const busy = [
      {
        startMs: new Date('2027-02-01T10:30:00Z').getTime(),
        endMs: new Date('2027-02-01T11:30:00Z').getTime(),
      },
    ];

    const compatible = countCompatibleSlots(
      [
        { start_time: slot1Start, end_time: slot1End },
        { start_time: slot2Start, end_time: slot2End },
      ],
      busy
    );
    expect(compatible).toBe(1);
  });

  test('new users with no preferences still receive neutral discovery scores', () => {
    const result = scoreMatchCandidate({
      listingTitle: 'Balcony Gardening',
      listingDescription: 'Plant care guide.',
      listingCategoryId: 'garden',
      listingCategoryName: 'Gardening',
      listingExchangeType: 'SERVICE',
      providerUsername: 'mert',
      providerWantedCategoryIds: [],
      providerWantedTags: [],
      providerReputationScore: 3.5,
      providerReputationConfidence: 0,
      providerRatingsCount: 0,
      callerWantedCategoryIds: [],
      callerWantedTags: [],
      callerOfferedCategoryIds: [],
      callerOfferedText: '',
      callerAvailableBalance: 100,
      listingCreditCost: 10,
      compatibleSlotsCount: 0,
    });

    expect(result.score_breakdown.skill_match).toBe(13);
    expect(result.score_breakdown.mode_proximity_fit).toBe(15);
    expect(result.score_breakdown.affordability_fit).toBe(10);
    expect(result.match_score).toBeGreaterThan(40);
  });

  test('online and either delivery modes score full proximity even when users are far apart', () => {
    const far = {
      callerLocation: { city: 'Ankara', neighborhood: 'Çankaya', coordinates: [32.85, 39.92] as [number, number] },
      providerLocation: { city: 'Izmir', neighborhood: 'Alsancak', coordinates: [27.14, 38.42] as [number, number] },
      callerMaxDistanceKm: 5,
    };
    const online = scoreMatchCandidate({
      ...baseListing(),
      listingDeliveryMode: 'ONLINE',
      ...far,
    });
    const either = scoreMatchCandidate({
      ...baseListing(),
      listingDeliveryMode: 'EITHER',
      ...far,
    });

    expect(online.score_breakdown.mode_proximity_fit).toBe(15);
    expect(online.proximity_excluded).toBe(false);
    expect(either.score_breakdown.mode_proximity_fit).toBe(15);
    expect(either.proximity_excluded).toBe(false);
    expect(haversineKm(far.callerLocation.coordinates, far.providerLocation.coordinates)).toBeGreaterThan(100);
  });

  test('in-person proximity bands: neighborhood, city, neutral, and max-distance exclusion', () => {
    const caller = {
      city: 'Ankara',
      neighborhood: 'Çankaya',
      coordinates: [32.8597, 39.9208] as [number, number],
    };

    const sameNeighborhood = scoreMatchCandidate({
      ...baseListing(),
      listingDeliveryMode: 'IN_PERSON',
      callerLocation: caller,
      providerLocation: {
        city: 'Ankara',
        neighborhood: 'cankaya',
        coordinates: [32.87, 39.93] as [number, number],
      },
      callerMaxDistanceKm: 20,
    });
    expect(sameNeighborhood.score_breakdown.mode_proximity_fit).toBe(15);
    expect(sameNeighborhood.proximity_excluded).toBe(false);

    const sameCity = scoreMatchCandidate({
      ...baseListing(),
      listingDeliveryMode: 'IN_PERSON',
      callerLocation: caller,
      providerLocation: {
        city: 'Ankara',
        neighborhood: 'Keçiören',
        coordinates: [32.866, 39.98] as [number, number],
      },
      callerMaxDistanceKm: 20,
    });
    expect(sameCity.score_breakdown.mode_proximity_fit).toBe(10);

    const within2km = scoreMatchCandidate({
      ...baseListing(),
      listingDeliveryMode: 'IN_PERSON',
      callerLocation: caller,
      providerLocation: {
        city: 'Ankara',
        neighborhood: 'Kızılay',
        coordinates: [32.8597, 39.93] as [number, number],
      },
    });
    expect(haversineKm(caller.coordinates, [32.8597, 39.93])).toBeLessThanOrEqual(2);
    expect(within2km.score_breakdown.mode_proximity_fit).toBe(15);

    const missing = scoreMatchCandidate({
      ...baseListing(),
      listingDeliveryMode: 'IN_PERSON',
      callerLocation: { city: '', neighborhood: '' },
      providerLocation: { city: 'Ankara', neighborhood: 'Çankaya' },
    });
    expect(missing.score_breakdown.mode_proximity_fit).toBe(8);
    expect(missing.proximity_excluded).toBe(false);

    const tooFar = scoreMatchCandidate({
      ...baseListing(),
      listingDeliveryMode: 'IN_PERSON',
      callerLocation: caller,
      callerMaxDistanceKm: 10,
      providerLocation: {
        city: 'Istanbul',
        neighborhood: 'Kadıköy',
        coordinates: [29.03, 40.99] as [number, number],
      },
    });
    expect(tooFar.proximity_excluded).toBe(true);
    expect(tooFar.score_breakdown.mode_proximity_fit).toBe(0);
  });
});

function baseListing() {
  return {
    listingTitle: 'Local lesson',
    listingDescription: 'Hands-on practice.',
    listingCategoryId: 'music',
    listingCategoryName: 'Music',
    listingExchangeType: 'SERVICE' as const,
    providerUsername: 'neighbor',
    providerWantedCategoryIds: [] as string[],
    providerWantedTags: [] as string[],
    providerReputationScore: 3.5,
    providerReputationConfidence: 0,
    providerRatingsCount: 0,
    callerWantedCategoryIds: [] as string[],
    callerWantedTags: [] as string[],
    callerOfferedCategoryIds: [] as string[],
    callerOfferedText: '',
    callerAvailableBalance: 100,
    listingCreditCost: 40,
    compatibleSlotsCount: 0,
  };
}
