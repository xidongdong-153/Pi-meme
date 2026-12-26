import { createHash, randomUUID } from 'node:crypto'
import type { SwarmActor, SwarmDelivery, SwarmMention, SwarmPost, SwarmPostInput } from '@pi-meme/contracts/swarm'
import { assertSwarmSequence, type SwarmHistory } from './swarm-history'

const inlineMentions = /(?<![\w.%+@-])@(?:\{([^{}\r\n]+)\}|([\p{L}\p{N}_-]+))/giu
const inlineReferences = /(?<![\w#])#(\d+)\b/gu

export function newSwarmPost(
  history: SwarmHistory,
  actor: SwarmActor,
  input: SwarmPostInput,
  createdAt: string,
  parseInlineMentions: boolean,
): SwarmPost {
  if (typeof input?.text !== 'string' || !input.text.trim()) throw new Error('Swarm 帖子正文不能为空')
  if (input.threadId !== undefined && !history.threads.has(input.threadId)) throw new Error('Swarm 线程不存在')
  if (input.mentions !== undefined && !Array.isArray(input.mentions)) throw new Error('Swarm 提及格式无效')
  if (input.references !== undefined && !Array.isArray(input.references)) throw new Error('Swarm 帖子引用格式无效')

  const authorMemberId = actor.kind === 'member' ? actor.memberId : undefined
  const author = authorMemberId ? history.members.get(authorMemberId) : undefined
  if (actor.kind === 'member' && (!author || author.status === 'removed')) throw new Error('Swarm 发帖成员不存在')

  const activeMembers = [...history.members.values()].filter((member) => member.status !== 'removed')
  const groups = [...history.groups.values()]
  const mentions = new Map<string, SwarmMention>()
  const recipients = new Set<string>()
  const recipientsFor = (groupId?: string) =>
    activeMembers
      .filter((member) => member.memberId !== authorMemberId && (groupId === undefined || member.groupId === groupId))
      .map((member) => member.memberId)
  const normalized = (value: string) => value.trim().toLowerCase()

  const addMention = (value: string, explicit: boolean) => {
    if (typeof value !== 'string') throw new Error('Swarm 提及格式无效')
    const token = value.trim().replace(/^@/, '')
    const name = normalized(token)
    if (name === 'all') {
      const memberIds = recipientsFor()
      mentions.set('all', { kind: 'all', memberIds })
      for (const memberId of memberIds) recipients.add(memberId)
      return
    }
    const exactMember = activeMembers.find((member) => member.memberId === token)
    const exactGroup = history.groups.get(token)
    const memberMatches =
      exactMember || exactGroup ? [] : activeMembers.filter((member) => normalized(member.name) === name)
    const groupMatches = exactMember || exactGroup ? [] : groups.filter((group) => normalized(group.name) === name)
    if (memberMatches.length + groupMatches.length > 1 || (exactMember && exactGroup)) {
      if (explicit) throw new Error(`Swarm 提及 @${token} 有多个目标，请使用成员或工作组 ID`)
      return
    }
    const member = exactMember ?? memberMatches[0]
    const group = exactGroup ?? groupMatches[0]
    if (member) {
      mentions.set(`member:${member.memberId}`, { kind: 'member', memberId: member.memberId })
      recipients.add(member.memberId)
    } else if (group) {
      const memberIds = recipientsFor(group.groupId)
      mentions.set(`group:${group.groupId}`, { kind: 'group', groupId: group.groupId, memberIds })
      for (const memberId of memberIds) recipients.add(memberId)
    } else if (explicit) {
      throw new Error(`Swarm 提及 @${token} 不在当前团队`)
    }
  }
  for (const value of input.mentions ?? []) addMention(value, true)
  if (parseInlineMentions) {
    for (const match of input.text.matchAll(inlineMentions)) addMention(match[1] ?? match[2]!, false)
  }
  if (authorMemberId) recipients.delete(authorMemberId)

  const references = new Set<number>()
  for (const seq of input.references ?? []) {
    assertSwarmSequence(seq, 1)
    if (!history.posts[seq - 1]) throw new Error(`Swarm 帖子 #${seq} 不存在`)
    references.add(seq)
  }
  for (const match of input.text.matchAll(inlineReferences)) {
    const seq = Number(match[1])
    if (history.posts[seq - 1]) references.add(seq)
  }

  return {
    postId: randomUUID(),
    seq: history.posts.length + 1,
    author: actor,
    authorMemberId,
    text: input.text,
    mentions: [...mentions.values()],
    recipientMemberIds: [...recipients],
    references: [...references],
    threadId: input.threadId,
    createdAt,
  }
}

export function newSwarmDelivery(post: SwarmPost, memberId: string): SwarmDelivery {
  const deliveryId = createHash('sha256')
    .update(JSON.stringify([post.postId, memberId]))
    .digest('hex')
  return {
    deliveryId,
    postId: post.postId,
    postSeq: post.seq,
    memberId,
    state: 'pending',
    createdAt: post.createdAt,
    updatedAt: post.createdAt,
  }
}
