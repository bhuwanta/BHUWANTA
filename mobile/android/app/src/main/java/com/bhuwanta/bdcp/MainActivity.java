package com.bhuwanta.bdcp;

import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.WebViewListener;
import java.util.Collections;

public class MainActivity extends BridgeActivity {

    // Hides links to the website home page ("Back to Website") before the page draws.
    private static final String HIDE_WEBSITE_LINKS =
        "const s = new CSSStyleSheet(); s.replaceSync('a[href=\"/\"]{display:none!important}');" +
        "document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];";

    // Never keep people waiting on the opening screen longer than this.
    private static final int OPENING_SCREEN_MAX_MS = 10000;

    private FrameLayout openingScreen;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        showOpeningScreen();
        lockPhonesToPortrait(getResources().getConfiguration());
        EdgeToEdge.enable(this);

        getBridge().setWebViewClient(
            new BridgeWebViewClient(getBridge()) {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri url = request.getUrl();
                    // Website and CRM pages never open, in the app or in the browser.
                    if (request.isForMainFrame() && isOutsidePortal(url)) {
                        return true;
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }
            }
        );

        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(
                getBridge().getWebView(),
                HIDE_WEBSITE_LINKS,
                Collections.singleton("https://bhuwanta.com")
            );
        }

        // Back goes to the previous page. On the first page it puts the app in
        // the background instead of closing it, so nothing half-typed is lost.
        getOnBackPressedDispatcher()
            .addCallback(
                this,
                new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            moveTaskToBack(true);
                        }
                    }
                }
            );
    }

    /** Covers the page with the CRM logo until the first page has loaded. */
    private void showOpeningScreen() {
        ImageView logo = new ImageView(this);
        logo.setImageBitmap(BrandLogo.current(this));
        logo.setContentDescription(getString(R.string.app_name));
        int size = Math.round(200 * getResources().getDisplayMetrics().density);

        openingScreen = new FrameLayout(this);
        openingScreen.setBackgroundColor(ContextCompat.getColor(this, R.color.ic_launcher_background));
        openingScreen.setClickable(true); // Taps must not reach the page underneath.
        openingScreen.addView(logo, new FrameLayout.LayoutParams(size, size, Gravity.CENTER));
        // Capacitor pads the window for the status and navigation bars. Reach
        // past that padding so the green fills the whole screen.
        ViewGroup window = (ViewGroup) getWindow().getDecorView();
        window.setClipToPadding(false);
        FrameLayout.LayoutParams fill = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        );
        int beyond = -size;
        fill.setMargins(beyond, beyond, beyond, beyond);
        window.addView(openingScreen, fill);

        getBridge()
            .addWebViewListener(
                new WebViewListener() {
                    @Override
                    public void onPageLoaded(WebView webView) {
                        hideOpeningScreen();
                    }
                }
            );
        openingScreen.postDelayed(this::hideOpeningScreen, OPENING_SCREEN_MAX_MS);

        new Thread(() -> {
            Bitmap updated = BrandLogo.fetchIfChanged(getApplicationContext());
            if (updated != null) runOnUiThread(() -> logo.setImageBitmap(updated));
        }).start();
    }

    private void hideOpeningScreen() {
        if (openingScreen == null) return;
        View screen = openingScreen;
        openingScreen = null;
        screen.animate().alpha(0f).setDuration(200).withEndAction(() -> {
            ViewGroup window = (ViewGroup) screen.getParent();
            window.removeView(screen);
            window.setClipToPadding(true);
        });
    }

    /** Android writes the login cookie to disk only now and then. Save it
     *  whenever the app is left, so closing the app doesn't sign people out. */
    @Override
    public void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    /** Unfolding a foldable changes its screen size, so check again. */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        lockPhonesToPortrait(newConfig);
    }

    /** Phones stay upright. Tablets (600dp and wider) may rotate. */
    private void lockPhonesToPortrait(Configuration config) {
        boolean isTablet = config.smallestScreenWidthDp >= 600;
        setRequestedOrientation(isTablet ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
    }

    /** True for the public website and the CRM. This app is only the BDCP portal. */
    private static boolean isOutsidePortal(Uri url) {
        String path = url.getPath();
        return (
            "bhuwanta.com".equals(url.getHost()) &&
            path != null &&
            !path.equals("/login") &&
            !path.equals("/REALESTATE_SOFTWARE") &&
            !path.startsWith("/REALESTATE_SOFTWARE/") &&
            !path.startsWith("/api/")
        );
    }
}
