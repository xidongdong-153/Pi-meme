import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parse, printParseErrorCode, type ParseError } from 'jsonc-parser'
import type { ModelDefinition } from './model-credentials'

type ModelDocument = Record<string, unknown> & { providers: Record<string, ModelDefinition> }

export async function readModelDocument(file: string) {
  let content: string
  try {
    content = await readFile(file, 'utf8')
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('无法读取 Pi 模型配置文件，请检查文件权限')
    content = ''
  }
  const revision = createHash('sha256').update(content).digest('hex')
  const errors: ParseError[] = []
  const data: ModelDocument = content
    ? parse(content.replace(/^\uFEFF/, ''), errors, { allowTrailingComma: true })
    : { providers: {} }
  if (errors.length)
    throw new Error(
      `模型配置 JSON 无效：${printParseErrorCode(errors[0].error)}，位置 ${errors[0].offset}。请修正文件后刷新`,
    )
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    !data.providers ||
    typeof data.providers !== 'object' ||
    Array.isArray(data.providers)
  )
    throw new Error('模型配置必须是包含 providers 对象的 JSON')
  return { data, revision }
}
