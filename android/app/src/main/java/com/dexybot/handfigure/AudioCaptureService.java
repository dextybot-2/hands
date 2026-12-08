package com.dexybot.handfigure;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import java.util.concurrent.atomic.AtomicBoolean;

public class AudioCaptureService extends Service {
    static final String ACTION_START = "com.dexybot.handfigure.START_AUDIO_CAPTURE";
    static final String ACTION_STOP = "com.dexybot.handfigure.STOP_AUDIO_CAPTURE";
    static final String EXTRA_RESULT_CODE = "projectionResultCode";
    static final String EXTRA_RESULT_DATA = "projectionResultData";

    private static final String TAG = "AudioCaptureService";
    private static final String CHANNEL_ID = "audio_capture";
    private static final int NOTIFICATION_ID = 24;
    private static final int SAMPLE_RATE = 16000;

    private final AtomicBoolean running = new AtomicBoolean(false);
    private MediaProjection projection;
    private MediaProjection.Callback projectionCallback;
    private AudioRecord recorder;
    private Thread captureThread;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            stopCapture();
            stopSelf(startId);
            return START_NOT_STICKY;
        }

        startCaptureForeground();
        try {
            beginCapture(intent);
        } catch (Exception error) {
            Log.e(TAG, "System playback capture failed.", error);
            AudioReactivePlugin.sendStatus("error", "System audio capture failed.");
            stopCapture();
            stopSelf(startId);
        }
        return START_NOT_STICKY;
    }

    private void startCaptureForeground() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                new NotificationChannel(CHANNEL_ID, "Music mode", NotificationManager.IMPORTANCE_LOW)
            );
        }

        Intent launch = new Intent(this, MainActivity.class);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this,
            0,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Hand Figure is listening")
            .setContentText("Music mode is reacting to available audio.")
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void beginCapture(Intent intent) {
        int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0);
        Intent resultData = getResultData(intent);
        if (resultData == null) throw new IllegalStateException("Missing system audio consent result.");

        MediaProjectionManager manager =
            (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        projection = manager.getMediaProjection(resultCode, resultData);
        projectionCallback = new MediaProjection.Callback() {
            @Override
            public void onStop() {
                AudioReactivePlugin.sendStatus("error", "System audio capture was stopped.");
                stopCapture();
                stopSelf();
            }
        };
        projection.registerCallback(projectionCallback, null);

        AudioPlaybackCaptureConfiguration config = new AudioPlaybackCaptureConfiguration.Builder(projection)
            .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
            .addMatchingUsage(AudioAttributes.USAGE_GAME)
            .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
            .build();
        AudioFormat format = new AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(SAMPLE_RATE)
            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
            .build();
        int minBuffer = AudioRecord.getMinBufferSize(
            SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        );
        recorder = new AudioRecord.Builder()
            .setAudioFormat(format)
            .setAudioPlaybackCaptureConfig(config)
            .setBufferSizeInBytes(Math.max(minBuffer * 2, SAMPLE_RATE / 2))
            .build();
        if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
            throw new IllegalStateException("Unable to initialize audio capture.");
        }

        recorder.startRecording();
        running.set(true);
        captureThread = new Thread(this::readAudio, "hand-figure-audio-capture");
        captureThread.start();
        AudioReactivePlugin.sendStatus("active", "System audio active · microphone fallback ready");
    }

    private Intent getResultData(Intent intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent.class);
        }
        return intent.getParcelableExtra(EXTRA_RESULT_DATA);
    }

    private void readAudio() {
        short[] samples = new short[SAMPLE_RATE / 10];
        while (running.get()) {
            int count = recorder.read(samples, 0, samples.length);
            if (count < 0) {
                if (running.get()) {
                    AudioReactivePlugin.sendStatus("error", "System audio stream ended.");
                    stopSelf();
                }
                return;
            }
            if (count == 0) continue;

            double squareSum = 0;
            for (int i = 0; i < count; i++) {
                double value = samples[i] / 32768.0;
                squareSum += value * value;
            }
            AudioReactivePlugin.sendFrame(
                Math.sqrt(squareSum / count),
                bandLevel(samples, count, new double[] { 60, 100, 160, 220 }),
                bandLevel(samples, count, new double[] { 300, 600, 1000, 1800 }),
                bandLevel(samples, count, new double[] { 2500, 4000, 6000 })
            );
        }
    }

    private double bandLevel(short[] samples, int count, double[] frequencies) {
        double sum = 0;
        for (double frequency : frequencies) {
            double coefficient = 2 * Math.cos(2 * Math.PI * frequency / SAMPLE_RATE);
            double previous = 0;
            double previousPrevious = 0;
            for (int i = 0; i < count; i++) {
                double current = samples[i] / 32768.0 + coefficient * previous - previousPrevious;
                previousPrevious = previous;
                previous = current;
            }
            double power = Math.max(
                0,
                previous * previous + previousPrevious * previousPrevious - coefficient * previous * previousPrevious
            );
            sum += Math.sqrt(power) * 2 / count;
        }
        return Math.min(1, sum / frequencies.length);
    }

    private void stopCapture() {
        running.set(false);
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (IllegalStateException ignored) {
                Log.d(TAG, "Audio recorder was already stopped.");
            }
            recorder.release();
            recorder = null;
        }
        if (projection != null) {
            if (projectionCallback != null) projection.unregisterCallback(projectionCallback);
            projection.stop();
            projection = null;
            projectionCallback = null;
        }
        if (captureThread != null && captureThread != Thread.currentThread()) {
            captureThread.interrupt();
            captureThread = null;
        }
        stopForeground(true);
    }

    @Override
    public void onDestroy() {
        stopCapture();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
