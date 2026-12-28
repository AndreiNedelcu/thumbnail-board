-- Once board-v2 is deployed. Uses the two secrets of supabase/schedule.sql (tb_api_url, tb_auth_token).
-- One run every hour: 40 channels, at most one search. The old collector stops: it would fill the old inbox again.
select cron.unschedule(jobid) from cron.job where jobname = 'thumbnail-board-discovery';
select cron.schedule('thumbnail-board-v2-collect','7 * * * *', $$
  select net.http_post(
    url := replace((select decrypted_secret from vault.decrypted_secrets where name='tb_api_url'), '/board-api', '/board-v2') || '/collect',
    headers := jsonb_build_object('Content-Type','application/json','X-Auth-Token',(select decrypted_secret from vault.decrypted_secrets where name='tb_auth_token')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);
