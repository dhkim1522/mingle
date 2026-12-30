import { Avatar } from '@mingle/ui'
import { type ComponentProps, createContext, type ReactNode, use, useEffect, useMemo, useState } from 'react'
import type { Client } from './api'
import { avatarTone } from './workspace-data'

// The page's security policy allows data: images, not blob: ones. The bytes behind an address
// never change, so one read serves every place in this tab.
type Photo = { url?: string; ready: Promise<string> }
type Store = { photos: Map<string, Photo>; waiting: (() => void)[]; active: number }
const stores = new WeakMap<Client, Store>()
// A long member list asks for many photos at once. The rest of the page must not wait behind them.
const together = 4

function storeOf(client: Client) {
  const store = stores.get(client) ?? { photos: new Map(), waiting: [], active: 0 }
  stores.set(client, store)
  return store
}
async function turn<T>(store: Store, job: () => Promise<T>) {
  if (store.active >= together) await new Promise<void>((go) => store.waiting.push(go))
  else store.active++
  try {
    return await job()
  } finally {
    // The place goes straight to the next in line.
    const next = store.waiting.shift()
    if (next) next()
    else store.active--
  }
}
function read(client: Client, path: string): Photo {
  const store = storeOf(client)
  const known = store.photos.get(path)
  if (known) return known
  const photo: Photo = {
    ready: turn(store, () => client.request<Blob>(path)).then(
      (blob) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => {
            photo.url = String(reader.result)
            resolve(photo.url)
          }
          reader.onerror = () => reject(reader.error)
          reader.readAsDataURL(new Blob([blob], { type: 'image/webp' }))
        }),
    ),
  }
  store.photos.set(path, photo)
  // The next avatar that needs it tries again.
  photo.ready.catch(() => store.photos.delete(path))
  return photo
}

/** An image from the server as an address to show. Undefined without one, while it loads and when it fails. */
export function useImage(client: Client | undefined, path?: string) {
  const [loaded, setLoaded] = useState<{ path: string; url: string }>()
  useEffect(() => {
    if (!client || !path) return
    let live = true
    read(client, path).ready.then(
      (url: string) => live && setLoaded({ path, url }),
      () => {},
    )
    return () => {
      live = false
    }
  }, [client, path])
  if (!client || !path) return undefined
  return loaded?.path === path ? loaded.url : stores.get(client)?.photos.get(path)?.url
}
/** A member's photo. The name shows while there is none. */
export const usePhoto = (client: Client | undefined, id?: string) =>
  useImage(client, id && '/member-photos/' + encodeURIComponent(id))

type People = readonly { id: string; photoId?: string }[]
const Photos = createContext<{ client: Client; ids: Map<string, string> } | undefined>(undefined)
/** Lets every avatar below find its member's photo by member ID. */
export function PhotoProvider({
  client,
  people,
  children,
}: {
  client: Client
  people?: People
  children: ReactNode
}) {
  const value = useMemo(
    () => ({
      client,
      ids: new Map(people?.flatMap((p) => (p.photoId ? [[p.id, p.photoId] as const] : []))),
    }),
    [client, people],
  )
  return <Photos value={value}>{children}</Photos>
}

/** A member's avatar: the photo they set, or the last two letters of the name on their own colour. */
export function MemberAvatar({
  memberId,
  ...props
}: Omit<ComponentProps<typeof Avatar>, 'src'> & { memberId: string }) {
  const photos = use(Photos)
  const src = usePhoto(photos?.client, photos?.ids.get(memberId))
  return <Avatar tone={avatarTone(memberId)} {...props} src={src} />
}
