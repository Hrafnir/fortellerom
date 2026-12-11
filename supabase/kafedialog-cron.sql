-- Run after deploying the function. The worker rechecks expiry server-side.
select cron.schedule('kafedialog-expiry-v1','*/5 * * * *',$job$
  delete from kafe_private.attempts where since < now() - interval '10 minutes';
  delete from kafe_private.traffic where day < current_date - 62;
  select net.http_post(
    url:='https://mbdfibkufvpssbemkylq.supabase.co/functions/v1/kafedialog',
    headers:=jsonb_build_object('Content-Type','application/json','x-kafe-schedule', s.token),
    body:='{"action":"sweep"}'::jsonb, timeout_milliseconds:=120000)
  from kafe_private.scheduler s
  where exists(select 1 from kafe_private.classes where expires <= now() or deleting);
$job$);
