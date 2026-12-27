package de.piotrostrowski.panel;

import android.content.pm.PackageManager;

import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.TwaLauncher;

/**
 * Runs the panel on Chrome's engine even when another browser is the default:
 * with Samsung Internet the panel's push messages were accepted but never shown.
 */
public class PanelActivity extends LauncherActivity {
    private static final String CHROME = "com.android.chrome";

    @Override
    protected TwaLauncher createTwaLauncher() {
        try {
            if (getPackageManager().getApplicationInfo(CHROME, 0).enabled) return new TwaLauncher(this, CHROME);
        } catch (PackageManager.NameNotFoundException e) {
            // No Chrome on this phone: use the default browser
        }
        return super.createTwaLauncher();
    }
}
