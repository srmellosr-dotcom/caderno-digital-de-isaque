-- Caderno Digital de Isaque
-- Execute este script uma única vez no Supabase: SQL Editor > New query > Run.

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Sem título',
  content text not null default '',
  category text not null default 'Pessoal'
    check (category in ('Pessoal', 'Ideias', 'Trabalho', 'Estudos', 'Projetos')),
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists notes_user_updated_idx
  on public.notes (user_id, updated_at desc);

alter table public.notes enable row level security;

drop policy if exists "Users can read their own notes" on public.notes;
create policy "Users can read their own notes"
  on public.notes for select
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own notes" on public.notes;
create policy "Users can create their own notes"
  on public.notes for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own notes" on public.notes;
create policy "Users can update their own notes"
  on public.notes for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own notes" on public.notes;
create policy "Users can delete their own notes"
  on public.notes for delete
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.notes to authenticated;

-- Anexos de imagem das anotações (bucket privado).
alter table public.notes add column if not exists image_paths text[] not null default '{}';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('note-images', 'note-images', false, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists "Users can view their own note images" on storage.objects;
create policy "Users can view their own note images" on storage.objects for select to authenticated
using (bucket_id = 'note-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can upload their own note images" on storage.objects;
create policy "Users can upload their own note images" on storage.objects for insert to authenticated
with check (bucket_id = 'note-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can delete their own note images" on storage.objects;
create policy "Users can delete their own note images" on storage.objects for delete to authenticated
using (bucket_id = 'note-images' and (storage.foldername(name))[1] = auth.uid()::text);