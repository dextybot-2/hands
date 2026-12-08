package com.dexybot.handfigure;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.ActivityCallback;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionCallback;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import org.json.JSONException;

@CapacitorPlugin(
    name = "AudioReactive",
    permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) }
)
public class AudioReactivePlugin extends Plugin {
    private static final String TAG = "AudioReactive";
    private static AudioReactivePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("System audio capture requires Android 10 or later.");
            return;
        }

        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "permissionResult");
            return;
        }

        requestPlaybackCapturePermission(call);
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("Microphone permission is required for audio-reactive mode.");
            return;
        }
        requestPlaybackCapturePermission(call);
    }

    private void requestPlaybackCapturePermission(PluginCall call) {
        MediaProjectionManager manager =
            (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        startActivityForResult(call, manager.createScreenCaptureIntent(), "projectionResult");
    }

    @ActivityCallback
    private void projectionResult(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("System audio capture permission was not granted.");
            return;
        }

        Intent service = new Intent(getContext(), AudioCaptureService.class)
            .setAction(AudioCaptureService.ACTION_START)
            .putExtra(AudioCaptureService.EXTRA_RESULT_CODE, result.getResultCode())
            .putExtra(AudioCaptureService.EXTRA_RESULT_DATA, result.getData());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(service);
        } else {
            getContext().startService(service);
        }
        JSObject response = new JSObject();
        try {
            response.put("started", true);
            call.resolve(response);
        } catch (JSONException error) {
            call.reject("Unable to start system audio capture.", error);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Intent service = new Intent(getContext(), AudioCaptureService.class).setAction(AudioCaptureService.ACTION_STOP);
        getContext().startService(service);
        call.resolve();
    }

    static void sendFrame(double rms, double bass, double mid, double treble) {
        AudioReactivePlugin plugin = instance;
        if (plugin == null || plugin.getActivity() == null) return;
        plugin.getActivity().runOnUiThread(() -> {
            JSObject frame = new JSObject();
            try {
                frame.put("rms", rms);
                frame.put("bass", bass);
                frame.put("mid", mid);
                frame.put("treble", treble);
                plugin.notifyListeners("audioFrame", frame);
            } catch (JSONException error) {
                Log.e(TAG, "Unable to deliver audio frame.", error);
            }
        });
    }

    static void sendStatus(String status, String message) {
        AudioReactivePlugin plugin = instance;
        if (plugin == null || plugin.getActivity() == null) return;
        plugin.getActivity().runOnUiThread(() -> {
            JSObject event = new JSObject();
            try {
                event.put("status", status);
                event.put("message", message);
                plugin.notifyListeners("audioStatus", event);
            } catch (JSONException error) {
                Log.e(TAG, "Unable to deliver audio status.", error);
            }
        });
    }
}
