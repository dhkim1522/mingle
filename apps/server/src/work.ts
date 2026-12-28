import { companyCalendar, createCompanyEvent, getCompanyEvent, updateCompanyEvent } from './company-calendar'
import { type Access, type Context, empty, fail, page } from './core'
import { home } from './home'
import { calendar, createEvent, getEvent, ownerEvents, updateEvent } from './work-calendar'
import {
  advanceRead,
  editMessage,
  forwardMessage,
  inviteMembers,
  leaveRoom,
  listMessages,
  openRoom,
  ownerChatRows,
  removeMessage,
  renameRoom,
  replayChat,
  rooms,
  searchMessageRooms,
  searchMessages,
  sendMessage,
  setRoomHidden,
  setRoomPreferences,
} from './work-chat'
import { editNotice, endNotice, listNotices, postNotice, replayNotice } from './work-notices'
import {
  createProject,
  createTask,
  getProject,
  getTask,
  getTaskMessage,
  listProjects,
  listTasks,
  ownerTeamRows,
  updateProject,
  updateTask,
} from './work-team'

export { canReceive } from './work-chat'

export async function work(ctx: Context): Promise<{ status: number; body?: unknown }> {
  switch (ctx.op) {
    case 'listRooms':
      return { status: 200, body: page(ctx, await rooms(ctx)) }
    case 'openRoom':
      return openRoom(ctx)
    case 'inviteMembers':
      return inviteMembers(ctx)
    case 'renameRoom':
      return { status: 200, body: await renameRoom(ctx) }
    case 'setRoomPreferences':
      return { status: 200, body: await setRoomPreferences(ctx) }
    case 'setRoomHidden':
      return setRoomHidden(ctx)
    case 'leaveRoom':
      return leaveRoom(ctx)
    case 'searchMessages':
      return { status: 200, body: await searchMessages(ctx) }
    case 'searchMessageRooms':
      return { status: 200, body: await searchMessageRooms(ctx) }
    case 'listMessages':
      return { status: 200, body: page(ctx, await listMessages(ctx)) }
    case 'sendMessage':
      return { status: 201, body: await sendMessage(ctx) }
    case 'advanceRead':
      return { status: 200, body: await advanceRead(ctx) }
    case 'removeMessage':
      return removeMessage(ctx)
    case 'editMessage':
      return { status: 200, body: await editMessage(ctx) }
    case 'forwardMessage':
      return { status: 201, body: await forwardMessage(ctx) }
    case 'listRoomNotices':
      return { status: 200, body: await listNotices(ctx) }
    case 'postRoomNotice':
      return { status: 201, body: await postNotice(ctx) }
    case 'editRoomNotice':
      return { status: 200, body: await editNotice(ctx) }
    case 'endRoomNotice':
      return { status: 200, body: await endNotice(ctx) }
    case 'listProjects':
      return { status: 200, body: page(ctx, await listProjects(ctx)) }
    case 'updateProject':
      return { status: 200, body: await updateProject(ctx) }
    case 'createProject':
      return { status: 201, body: await createProject(ctx) }
    case 'listTasks':
      return { status: 200, body: page(ctx, await listTasks(ctx)) }
    case 'createTask':
      return { status: 201, body: await createTask(ctx) }
    case 'getTask':
      return { status: 200, body: await getTask(ctx) }
    case 'getTaskMessage':
      return { status: 200, body: await getTaskMessage(ctx) }
    case 'updateTask':
      return { status: 200, body: await updateTask(ctx) }
    case 'getCalendar':
      return { status: 200, body: page(ctx, await calendar(ctx)) }
    case 'createEvent':
      return { status: 201, body: await createEvent(ctx) }
    case 'getEvent':
      return { status: 200, body: await getEvent(ctx) }
    case 'cancelEvent':
    case 'updateEvent':
      return { status: 200, body: await updateEvent(ctx) }
    case 'getHome':
      return { status: 200, body: await home(ctx as Access) }
    case 'getCompanyCalendar':
      return { status: 200, body: await companyCalendar(ctx) }
    case 'createCompanyEvent':
      return { status: 201, body: await createCompanyEvent(ctx) }
    case 'getCompanyEvent':
      return { status: 200, body: await getCompanyEvent(ctx) }
    case 'cancelCompanyEvent':
    case 'updateCompanyEvent': {
      const event = await updateCompanyEvent(ctx)
      return event ? { status: 200, body: event } : empty
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}

export async function replayWork(ctx: Context, id: string): Promise<unknown> {
  switch (ctx.op) {
    case 'openRoom':
    case 'inviteMembers':
    case 'renameRoom':
    case 'setRoomPreferences':
    case 'sendMessage':
    case 'editMessage':
    case 'advanceRead':
    case 'forwardMessage':
      return replayChat(ctx, id)
    case 'postRoomNotice':
    case 'editRoomNotice':
    case 'endRoomNotice':
      return replayNotice(ctx, id)
    case 'updateProject':
      return getProject(ctx, id)
    case 'createProject':
      return (await listProjects(ctx, id))[0] ?? fail(404, 'NOT_FOUND')
    case 'createTask':
    case 'updateTask':
      return getTask(ctx, id)
    case 'createEvent':
    case 'cancelEvent':
    case 'updateEvent':
      return getEvent(ctx, id)
    case 'createCompanyEvent':
    case 'cancelCompanyEvent':
    case 'updateCompanyEvent':
      return getCompanyEvent(ctx, id)
    default:
      return fail(404, 'NOT_FOUND')
  }
}

// Only the audited platform route with an active tenant selection may call this projection.
export async function ownerRows(
  ctx: Context,
  collection: string,
  id?: string,
): Promise<
  Array<{
    id: string
    etag: string
    value: unknown
  }>
> {
  switch (collection) {
    case 'rooms':
    case 'messages':
      return ownerChatRows(ctx, collection, id)
    case 'projects':
    case 'tasks':
      return ownerTeamRows(ctx, collection, id)
    case 'events':
      return ownerEvents(ctx, id)
    default:
      return fail(404, 'NOT_FOUND')
  }
}
