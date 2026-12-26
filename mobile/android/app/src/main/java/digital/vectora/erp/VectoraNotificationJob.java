package digital.vectora.erp;

import android.app.job.JobParameters;
import android.app.job.JobService;

public class VectoraNotificationJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters params) {
        VectoraNotifications.EXECUTOR.execute(() -> {
            try {
                VectoraNotifications.poll(getApplicationContext(), false);
            } catch (Exception ignored) {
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
