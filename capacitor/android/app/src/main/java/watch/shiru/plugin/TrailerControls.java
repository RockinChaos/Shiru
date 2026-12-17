package watch.shiru.plugin;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Collections;

/**
 * Hides the controls YouTube overlays on preview trailers, which are the only embeds that use controls=0.
 * Only register this when supported, the app falls back to its own workaround when the plugin is missing.
 */
@CapacitorPlugin(name = "TrailerControls")
public class TrailerControls extends Plugin {

  private static final String ORIGIN = "https://www.youtube-nocookie.com";
  private static final String SCRIPT =
      "if (location.pathname.startsWith('/embed/') && new URLSearchParams(location.search).get('controls') === '0') {" +
          "  const sheet = new CSSStyleSheet();" +
          "  sheet.replaceSync('.ytPlayerControlsContainerHost { display: none !important; }');" +
          "  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];" +
      "}";

  public static boolean isSupported() {
    return WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
  }

  @Override
  public void load() {
    WebViewCompat.addDocumentStartJavaScript(getBridge().getWebView(), SCRIPT, Collections.singleton(ORIGIN));
  }
}
