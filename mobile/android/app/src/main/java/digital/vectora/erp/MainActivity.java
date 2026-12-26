package digital.vectora.erp;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private VectoraReleaseChecker releaseChecker;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(VectoraUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        releaseChecker = new VectoraReleaseChecker(this, getBridge());
        releaseChecker.check();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (releaseChecker != null) {
            releaseChecker.check();
        }
    }
}
