# Hands Motion Studio

**A little motion magic for your hands.** Shape a glowing 3D figure with gestures, make it move to music, and tune the whole studio to your style.

<p align="center">
  <a href="https://dextybot-2.github.io/hands/"><strong>Open the live studio →</strong></a>
  ·
  <a href="https://github.com/dextybot-2/hands/actions/workflows/pages.yml"><strong>Build status</strong></a>
</p>

<p align="center">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white">
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-3D-black?logo=threedotjs&logoColor=white">
  <img alt="MediaPipe" src="https://img.shields.io/badge/Hand%20tracking-MediaPipe-4285F4?logo=google&logoColor=white">
  <img alt="Installable PWA" src="https://img.shields.io/badge/Installable-PWA-8A2BE2">
</p>

Hands Motion Studio is a browser-based hand-tracking playground built with Three.js and MediaPipe. Your camera feed is processed on your device; there is no app backend.

## What you can do

- **Play with shapes:** morphing prism, star cage, orbit cage, and a combined star-orbit look.
- **Make it yours:** choose a light palette, pin a shape, resize the figure (starts at 50%), and tune motion trails.
- **Color-grade the scene:** choose Clean glow, Prism shift, Arctic glass, Mono cinema, or Dreamwave. Filters transition across the camera, hand skeleton, and figure.
- **Set the mood:** try Flow, Pulse, or Orbit quick looks, or adjust detail for battery saver, balanced, or crisp rendering.
- **Move to music:** play a local audio file, use microphone input, or try Android system-audio capture where supported.
- **Use it on the go:** touch-friendly layout, camera switching, fullscreen, and an installable web app.

## Try it

Open the **[live studio](https://dextybot-2.github.io/hands/)** over HTTPS and allow camera access. For a camera-free preview, open the site with `?demo` at the end of the URL.

To run it locally:

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Build and preview the production version with:

```bash
npm run build
npm run preview
```

## Make it a web app

On a supported browser, choose **Install app** or **Add to Home Screen**. The app caches its shell and same-origin assets for repeat visits. Let the first visit finish loading the hand-tracking model and runtime before going offline.

## Controls

- Your **first hand** is the lead: the figure follows it with a springy hover.
- The number of raised fingers selects the shape: **0** cylinder, **1** line, **2** flat frame, **3** triangular prism, **4** cube, **5** pentagonal prism.
- Your **second hand** is the tool: pinch or close to shrink, open to grow, flick to spin, and twist your wrist to roll the figure.
- Quick movement adds a gentle bank and a brighter trail.
- The Instagram button opens [@_akash._t](https://www.instagram.com/_akash._t/).

## Music and privacy

Choose a local audio file to play and visualize its beats; the file stays on your device. In a regular browser, the app cannot listen directly to audio from other apps. On Android, **Enable music mode** can request system playback capture through Android's consent prompt. Capture depends on the source app allowing it; otherwise, the app falls back to microphone input. Microphone mode hears nearby speakers, not audio in headphones. Protected or non-capturable audio is unavailable.

Camera, microphone, and audio analysis run locally in the browser or Android app. The GitHub Pages host serves the site but does not receive camera or microphone data.

## Performance and tuning

The studio is tuned to stay usable on modest devices: camera input defaults to 640×480 at 24 fps, hand detection is limited to about 15 updates per second, and rendering uses a device-pixel-ratio cap with antialiasing disabled. Choose **Battery saver** to reduce render resolution, or **Crisp detail** when your device has room to spare.

For development, motion and rendering constants are in `CFG` near the top of `src/main.js`; gesture thresholds are in `src/hands.js`.

## Android

The same experience can be packaged in a Capacitor Android WebView. Install **JDK 21** and **Android SDK 36**, then run:

```bash
npm install
npm run android:sync
npm run android:open
```

To build a local debug APK on Windows:

```powershell
cd android
.\gradlew.bat assembleDebug
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. A Google Play release needs a signed Android App Bundle (AAB) and release signing configuration; a debug APK is not suitable for store submission.

## GitHub Pages

The [Pages workflow](.github/workflows/pages.yml) builds and deploys the site on pushes to `main`. The public site is **[dextybot-2.github.io/hands](https://dextybot-2.github.io/hands/)**.

## Built with

[Vite](https://vite.dev/) · [Three.js](https://threejs.org/) · [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)
