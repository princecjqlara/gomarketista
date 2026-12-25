-- Run once in each Supabase project. The Data API must not expose this schema.
create schema if not exists marketista_private;
revoke all on schema marketista_private from public, anon, authenticated;
create table if not exists marketista_private.operations(k text primary key, v text not null);
create table if not exists marketista_private.contacts(k text primary key, v text not null);
revoke all on all tables in schema marketista_private from public, anon, authenticated;
