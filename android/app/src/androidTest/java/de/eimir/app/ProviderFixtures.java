package de.eimir.app;

import android.content.Context;
import java.io.File;

/** Files the debug FileProvider may serve, standing in for another app's content:// URI. */
final class ProviderFixtures {
    private ProviderFixtures() {}

    static File file(Context context, String name) {
        File folder = new File(context.getCacheDir(), "provider-fixtures");
        if (!folder.isDirectory() && !folder.mkdirs()) {
            throw new IllegalStateException("Provider fixture folder unavailable");
        }
        return new File(folder, name);
    }
}
