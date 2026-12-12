-- Emergency pause for migration 028. Run through the authorized database operator.
-- Reapply only the GRANT EXECUTE statement from 028 to resume after review.
begin;
revoke execute on function
    public.guild_create_group_order(text,text,text,text,timestamptz,text,uuid),
    public.guild_move_group_order(bigint,integer,text,text,integer,uuid),
    guild_order_internal.guild_create_group_order(text,text,text,text,timestamptz,text,uuid),
    guild_order_internal.guild_move_group_order(bigint,integer,text,text,integer,uuid)
    from authenticated;
commit;
