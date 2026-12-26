package com.bhuwanta.bdcp;

import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.util.Collections;

public class MainActivity extends BridgeActivity {

    // Hides links to the website home page ("Back to Website") before the page draws.
    private static final String HIDE_WEBSITE_LINKS =
        "const s = new CSSStyleSheet(); s.replaceSync('a[href=\"/\"]{display:none!important}');" +
        "document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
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
