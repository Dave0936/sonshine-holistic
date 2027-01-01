-- White-label template: move the last business-specific values in the booking engine into settings.
--  * kids_category: which class category kids passes cover (was the hardcoded 'Kids & Teens' in pass_covers).
--    Null means kids passes cover nothing.
--  * business_name: used in the welcome notification for new sign-ups (was 'Sonshine Hollistic').
-- Defaults keep Sonshine's behaviour exactly as it was. A new client's seed sets its own values.

alter table public.settings add column if not exists kids_category text default 'Kids & Teens';
alter table public.settings add column if not exists business_name text not null default 'Sonshine Hollistic';

create or replace function public.pass_covers(p_product text, p_cls text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when pr.scope = 'kids' then coalesce(c.cat = (select s.kids_category from settings s limit 1), false) else c.pass end
  from products pr, classes c where pr.id = p_product and c.id = p_cls;
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, first, last)
  values (new.id, lower(new.email),
          coalesce(new.raw_user_meta_data ->> 'first', ''),
          coalesce(new.raw_user_meta_data ->> 'last', ''))
  on conflict (id) do nothing;
  insert into notifications (user_id, text)
  values (new.id, 'Welcome to ' || coalesce((select s.business_name from settings s limit 1), 'the app') || '! Please verify your email address.');
  return new;
end $$;

-- Owners and admins choose the kids pass category from Studio Settings.
create function public.set_kids_category(p_cat text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_staff(); v text := nullif(trim(coalesce(p_cat, '')), '');
begin
  update public.settings set kids_category = v where id;
  perform audit_log(uid, case when v is null then 'Kids passes set to cover no category' else format('Kids passes set to cover %s', v) end);
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.set_kids_category(text) from public, anon;
