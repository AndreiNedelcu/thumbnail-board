-- Once board-v2 is deployed with POST /publish. Uses the two secrets of supabase/schedule.sql (tb_api_url, tb_auth_token).
-- Every minute it looks at the mark of the board (tb2_board_mark: it only reads, some milliseconds) and asks for it to be published when it is another one.
select cron.schedule('thumbnail-board-v2-publish', '* * * * *', $$ select public.tb2_publish_late() $$);
-- The first time, without waiting for the clock:
select public.tb2_ask_publish();
