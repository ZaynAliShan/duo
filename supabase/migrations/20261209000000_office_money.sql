-- ============================================================================
-- Office money (Zain, 5 Dec): "anywhere we show the total money Zain has, office money must be shown
-- separately — it isn't all his."
--  accounts.holds_office   "this account holds office money" — set by the card's owner on the Wallet. The
--                          Wallet's total and Today's Wallet tile count only the accounts without it; office
--                          accounts are shown on a line of their own. Nothing here names a bank.
-- ============================================================================
alter table public.accounts add column holds_office boolean not null default false;
