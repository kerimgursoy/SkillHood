Markdown
# SkillHood Mobile

SkillHood is a cross-platform mobile client built with React Native, Expo, and TypeScript for peer-to-peer skill and service exchanges powered by an internal credit economy, escrow locks, dual confirmation, time-decaying reputation scoring, and GDPR/KVKK privacy controls.

## Prerequisites

- **Node.js (LTS)** and `npm`
- **Git**
- **VS Code** (or your preferred code editor)
- **Browser** (Chrome/Edge/Firefox with DevTools device toolbar for web simulation) or **Android Studio** (for Android emulator) or **Expo Go** (on a physical device)

## Installation

1. Clone the repository and enter the project directory:

```bash
git clone [https://github.com/kerimgursoy/SkillHood.git](https://github.com/kerimgursoy/SkillHood.git)
cd SkillHood
Install dependencies:

Bash
npm install
If you are starting from a fresh Expo template instead of cloning this repository, install the required packages:

Bash
npx expo install react-native-web react-dom @expo/metro-runtime
npx expo install @react-navigation/native @react-navigation/native-stack @react-navigation/bottom-tabs react-native-screens react-native-safe-area-context @expo/vector-icons
Running & Simulating Across Platforms
Windows, Linux, and macOS (Browser Mobile Simulation — Recommended)
Bash
npx expo start --web
Open the local URL in your browser, press F12 (Cmd + Option + I on macOS), enable the device toolbar, and choose a mobile viewport (such as iPhone 14 Pro or Pixel 7).

Windows, Linux, and macOS (Android Emulator)
Install Android Studio and create an Android Virtual Device (AVD) in Device Manager.

Start the emulator, then run:

Bash
npx expo start
Press a in the terminal to launch on the Android emulator.

macOS Only (iOS Simulator)
With Xcode installed on macOS:

Bash
npx expo start
Press i in the terminal to launch on the iOS Simulator.

Physical Phone (Android & iOS via Expo Go)
Install Expo Go on your phone, connect your computer and phone to the same network, run npx expo start, and scan the QR code.

Type Checking
Run TypeScript without emitting build files to verify types across the project:

Bash
npx tsc --noEmit