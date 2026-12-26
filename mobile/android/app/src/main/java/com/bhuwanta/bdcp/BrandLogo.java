package com.bhuwanta.bdcp;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * The logo on the opening screen. It is whatever is uploaded in the CRM: the
 * last downloaded copy is shown at once, and a newer one is fetched on every
 * launch. The logo built into the app is used until the first download.
 */
final class BrandLogo {

    private static final String LOGO_URL = "https://bhuwanta.com/api/branding/asset/logo.png";
    private static final int MAX_BYTES = 5 * 1024 * 1024;

    private BrandLogo() {}

    static Bitmap current(Context context) {
        Bitmap saved = BitmapFactory.decodeFile(file(context).getPath());
        return saved != null ? saved : BitmapFactory.decodeResource(context.getResources(), R.drawable.brand_logo);
    }

    /** Returns the new logo, or null if it hasn't changed or can't be fetched. Blocking. */
    static Bitmap fetchIfChanged(Context context) {
        HttpURLConnection connection = null;
        try {
            SharedPreferences prefs = context.getSharedPreferences("brand_logo", Context.MODE_PRIVATE);
            connection = (HttpURLConnection) new URL(LOGO_URL).openConnection();
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            String savedTag = prefs.getString("etag", null);
            if (savedTag != null && file(context).exists()) {
                connection.setRequestProperty("If-None-Match", savedTag);
            }
            // The server sends no ETag when it had to draw a stand-in logo.
            String etag = connection.getHeaderField("ETag");
            if (connection.getResponseCode() != 200 || etag == null) return null;

            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[16384];
                for (int n; (n = in.read(buffer)) != -1; ) {
                    bytes.write(buffer, 0, n);
                    if (bytes.size() > MAX_BYTES) return null;
                }
            }
            Bitmap logo = BitmapFactory.decodeByteArray(bytes.toByteArray(), 0, bytes.size());
            if (logo == null) return null;

            // Write beside the old file, then swap, so a killed app never leaves half a logo.
            File temp = new File(context.getFilesDir(), "brand_logo.tmp");
            try (FileOutputStream out = new FileOutputStream(temp)) {
                bytes.writeTo(out);
            }
            if (!temp.renameTo(file(context))) return null;
            prefs.edit().putString("etag", etag).apply();
            return logo;
        } catch (Exception e) {
            return null; // Offline or server trouble: keep the logo we have.
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static File file(Context context) {
        return new File(context.getFilesDir(), "brand_logo.png");
    }
}
