package de.piotrostrowski.panel;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.Intent;

import com.google.androidbrowserhelper.trusted.DelegationService;

/** Shows the panel's notifications. Tapping one always opens this app, never a browser tab. */
public class PanelNotificationService extends DelegationService {
    @Override
    public boolean onNotifyNotificationWithChannel(String platformTag, int platformId, Notification notification, String channelName) {
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (open != null) {
            notification.contentIntent = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            notification.flags |= Notification.FLAG_AUTO_CANCEL;
        }
        return super.onNotifyNotificationWithChannel(platformTag, platformId, notification, channelName);
    }
}
