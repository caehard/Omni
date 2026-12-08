package br.omni.mesa;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * App do Omni: uma WebView que abre a tela de início do servidor da mesa (vtt/inicio.html).
 * Sem servidor escolhido (ou se ele não responde), mostra assets/inicio.html para informar o endereço.
 * A página conversa com o app pela ponte "OmniApp" (conectar, trocarServidor, servidor).
 */
public class MainActivity extends Activity {
    private static final String LANCADOR = "file:///android_asset/inicio.html";
    private static final int ESCOLHER_ARQUIVO = 1;

    private WebView web;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> escolha;

    @Override
    protected void onCreate(Bundle salvo) {
        super.onCreate(salvo);
        prefs = getSharedPreferences("omni", MODE_PRIVATE);
        web = new WebView(this);
        web.setBackgroundColor(0xFF141414);
        setContentView(web);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // a tela não apaga no meio da sessão

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // música da mesa
        s.setAllowFileAccess(true);                   // a tela de escolher servidor vem dos assets
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString() + " OmniApp/1");
        web.addJavascriptInterface(new Ponte(), "OmniApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
                Uri u = pedido.getUrl();
                String esquema = String.valueOf(u.getScheme());
                if (esquema.equals("file") || esquema.equals("http") || esquema.equals("https")) {
                    if (esquema.equals("file") || mesmoServidor(u) || u.getPath() != null && u.getPath().startsWith("/vtt/")) {
                        return false; // páginas da mesa (inclusive convites de outro endereço do mesmo servidor)
                    }
                }
                abrirFora(u);
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest pedido, WebResourceError erro) {
                if (pedido.isForMainFrame()) {
                    v.loadUrl(LANCADOR + "?erro=" + Uri.encode(String.valueOf(erro.getDescription())));
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> retorno, FileChooserParams params) {
                if (escolha != null) escolha.onReceiveValue(null);
                escolha = retorno;
                try {
                    startActivityForResult(params.createIntent(), ESCOLHER_ARQUIVO); // retratos, mapas, músicas
                } catch (ActivityNotFoundException e) {
                    escolha = null;
                    return false;
                }
                return true;
            }
        });

        web.setDownloadListener((url, agente, disposicao, tipo, tamanho) -> {
            if (url.startsWith("http")) abrirFora(Uri.parse(url));
            else Toast.makeText(this, "Para exportar a mesa, use o navegador do PC.", Toast.LENGTH_LONG).show();
        });

        if (salvo != null) {
            web.restoreState(salvo);
        } else {
            String servidor = prefs.getString("servidor", "");
            web.loadUrl(servidor.isEmpty() ? LANCADOR : servidor + "/vtt/inicio.html");
        }
    }

    private boolean mesmoServidor(Uri u) {
        String servidor = prefs.getString("servidor", "");
        return !servidor.isEmpty() && u.toString().startsWith(servidor + "/");
    }

    private void abrirFora(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Nenhum app abre este link.", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int codigo, int resultado, Intent dados) {
        if (codigo == ESCOLHER_ARQUIVO && escolha != null) {
            escolha.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultado, dados));
            escolha = null;
            return;
        }
        super.onActivityResult(codigo, resultado, dados);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle estado) {
        super.onSaveInstanceState(estado);
        web.saveState(estado);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    /** Chamado pelas páginas (window.OmniApp). */
    private class Ponte {
        @JavascriptInterface
        public void conectar(String endereco, String chave) {
            final String servidor = endereco.replaceAll("/+$", "");
            prefs.edit().putString("servidor", servidor).apply();
            final String destino = servidor + "/vtt/inicio.html" + (chave == null || chave.isEmpty() ? "" : "#chave=" + Uri.encode(chave));
            runOnUiThread(() -> {
                web.clearHistory();
                web.loadUrl(destino);
            });
        }

        @JavascriptInterface
        public void trocarServidor() {
            runOnUiThread(() -> web.loadUrl(LANCADOR + "?trocar=1"));
        }

        @JavascriptInterface
        public String servidor() {
            return prefs.getString("servidor", "");
        }

        @JavascriptInterface
        public String versao() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }
    }
}
