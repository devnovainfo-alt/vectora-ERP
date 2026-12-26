package digital.vectora.erp;

import android.app.job.JobParameters;
import android.app.job.JobService;

public class VectoraWidgetJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters params) {
        VectoraWidgetData.EXECUTOR.execute(() -> {
            try {
                if (VectoraAgendaWidget.ids(this).length > 0) VectoraWidgetData.sync(getApplicationContext());
            } finally {
                jobFinished(params, false);
            }
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}
