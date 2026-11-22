-- Live project only: send due notifications every minute and queue the daily agenda at 07:00 Riyadh (04:00 UTC).
-- Where pg_cron or pg_net is not available (the PGlite tests) this does nothing. Re-running replaces the jobs.
do $outer$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron with schema pg_catalog;
    grant usage on schema cron to postgres;
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname in ('notify-dispatch', 'notify-agenda');
    perform cron.schedule('notify-dispatch', '* * * * *',
      'select public.dispatch_notifications(); select public.collect_push_results();');
    perform cron.schedule('notify-agenda', '0 4 * * *',
      $job$select public.enqueue_daily_agenda((now() at time zone 'Asia/Riyadh')::date);$job$);
  end if;
end
$outer$;
