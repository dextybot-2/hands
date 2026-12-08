import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeAudio = registerPlugin('AudioReactive');

export function createAudioReactive(onFrame, onStatus) {
  let context;
  let stream;
  let analyser;
  let stopSampling = () => {};
  let trackContext;
  let trackAnalyser;
  let trackSource;
  let trackPlayer;
  let trackObjectUrl;
  let mode = 'stopped';
  let starting = false;
  let frameListener;
  let statusListener;

  function removeNativeListeners() {
    const listeners = [frameListener, statusListener].filter(Boolean);
    frameListener = statusListener = undefined;
    return Promise.all(listeners.map((listener) => listener.remove()));
  }

  function watchAnalyser(sourceContext, sourceAnalyser, isActive) {
    const spectrum = new Uint8Array(sourceAnalyser.frequencyBinCount);
    const waveform = new Uint8Array(sourceAnalyser.fftSize);
    let frameId;
    const band = (low, high) => {
      const first = Math.max(1, Math.floor((low * sourceContext.sampleRate) / sourceAnalyser.fftSize));
      const last = Math.min(spectrum.length, Math.ceil((high * sourceContext.sampleRate) / sourceAnalyser.fftSize));
      let sum = 0;
      for (let i = first; i < last; i++) sum += spectrum[i];
      return last > first ? sum / (last - first) / 255 : 0;
    };

    function sample() {
      if (!isActive()) return;
      sourceAnalyser.getByteFrequencyData(spectrum);
      sourceAnalyser.getByteTimeDomainData(waveform);
      let squareSum = 0;
      for (const value of waveform) {
        const normalized = (value - 128) / 128;
        squareSum += normalized * normalized;
      }
      onFrame({
        rms: Math.sqrt(squareSum / waveform.length),
        bass: band(45, 250),
        mid: band(250, 2000),
        treble: band(2000, 9000),
      });
      frameId = requestAnimationFrame(sample);
    }

    sample();
    return () => cancelAnimationFrame(frameId);
  }

  async function startMicrophone() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not available in this browser.');
    }

    stream = await navigator.mediaDevices.getUserMedia({
      audio: { autoGainControl: false, echoCancellation: false, noiseSuppression: false },
      video: false,
    });
    context = new AudioContext();
    await context.resume();
    analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    mode = 'microphone';
    stopSampling = watchAnalyser(context, analyser, () => mode === 'microphone');
    onStatus('Listening through microphone', true);
  }

  async function playTrack(file, player) {
    await stop();
    if (!trackContext) {
      trackContext = new AudioContext();
      trackAnalyser = trackContext.createAnalyser();
      trackAnalyser.fftSize = 1024;
      trackSource = trackContext.createMediaElementSource(player);
      trackSource.connect(trackAnalyser);
      trackAnalyser.connect(trackContext.destination);
      trackPlayer = player;
      trackPlayer.addEventListener('play', () => {
        if (mode !== 'stopped' || !trackContext) return;
        mode = 'track';
        stopSampling = watchAnalyser(trackContext, trackAnalyser, () => mode === 'track');
        onStatus(`Playing ${trackPlayer.dataset.trackName || 'selected track'}`, true);
      });
      trackPlayer.addEventListener('ended', () => {
        mode = 'stopped';
        stopSampling();
        stopSampling = () => {};
        onFrame({ rms: 0, bass: 0, mid: 0, treble: 0 });
        onStatus('Track finished · choose another song to keep moving', false);
      });
    } else if (trackPlayer !== player) {
      throw new Error('Only one music player can be analyzed at a time.');
    }

    if (trackObjectUrl) URL.revokeObjectURL(trackObjectUrl);
    trackObjectUrl = URL.createObjectURL(file);
    player.src = trackObjectUrl;
    player.dataset.trackName = file.name;
    await trackContext.resume();
    mode = 'starting-track';
    try {
      await player.play();
    } catch (error) {
      mode = 'stopped';
      throw error;
    }
    mode = 'track';
    stopSampling = watchAnalyser(trackContext, trackAnalyser, () => mode === 'track');
    onStatus(`Playing ${file.name}`, true);
  }

  async function fallbackToMicrophone(reason) {
    if (mode !== 'native') return;
    mode = 'stopped';
    await NativeAudio.stop();
    await removeNativeListeners();
    onStatus(`${reason} Switching to microphone…`, false);
    try {
      await startMicrophone();
    } catch (error) {
      onStatus(`Audio unavailable: ${error.message}`, false);
    }
  }

  async function start() {
    if (mode !== 'stopped' || starting) return;
    starting = true;
    onStatus('Requesting audio access…', false);

    if (Capacitor.isNativePlatform()) {
      try {
        frameListener = await NativeAudio.addListener('audioFrame', onFrame);
        statusListener = await NativeAudio.addListener('audioStatus', (event) => {
          if (event.status === 'error') {
            void fallbackToMicrophone(event.message || 'System playback capture unavailable.');
          } else if (event.message) {
            onStatus(event.message, true);
          }
        });
        const result = await NativeAudio.start();
        if (!result.started) throw new Error('System playback capture did not start.');
        mode = 'native';
        starting = false;
        onStatus('System audio active · microphone fallback ready', true);
        return;
      } catch (error) {
        await NativeAudio.stop();
        await removeNativeListeners();
        onStatus('System audio unavailable · trying microphone…', false);
      }
    }

    try {
      await startMicrophone();
    } catch (error) {
      onStatus(`Audio unavailable: ${error.message}`, false);
      throw error;
    } finally {
      starting = false;
    }
  }

  async function stop() {
    mode = 'stopped';
    stopSampling();
    stopSampling = () => {};
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = undefined;
    }
    if (context) {
      await context.close();
      context = undefined;
      analyser = undefined;
    }
    if (trackPlayer) {
      trackPlayer.pause();
      trackPlayer.currentTime = 0;
    }
    if (Capacitor.isNativePlatform()) {
      await NativeAudio.stop();
      await removeNativeListeners();
    }
    onFrame({ rms: 0, bass: 0, mid: 0, treble: 0 });
    onStatus('Sound reactive · optional', false);
  }

  return { start, stop, playTrack };
}
