-- Once board-v2 is deployed with POST /publish. Uses the two secrets of supabase/schedule.sql (tb_api_url, tb_auth_token).
-- Every change asks to be published by itself; this is for the call that did not arrive. When there is nothing to do it reads two tiny tables.
select cron.schedule('thumbnail-board-v2-publish', '* * * * *', $$ select public.tb2_publish_late() $$);
-- The first time, without waiting for the clock:
select public.tb2_ask_publish();
