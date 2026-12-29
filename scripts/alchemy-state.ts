import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'

import { Option, Result, Schema as S } from 'effect'

import { AlchemyResourceState } from '../src/extractGraph'
import { selectStageFiles, type StageSelector } from '../src/selectStage'

const STATE_ROOT = '.alchemy/state'
const STACK_OUTPUT_BASENAME = '__stack_output__.json'

const findStateFilePaths = async (stateRoot: string): Promise<ReadonlyArray<string>> => {
	const glob = new Bun.Glob('**/*.json')
	const paths = await Array.fromAsync(glob.scan({ cwd: stateRoot }))
	return paths.filter(path => basename(path) !== STACK_OUTPUT_BASENAME)
}

const readResourceState = async (path: string): Promise<AlchemyResourceState> => {
	const content: unknown = await Bun.file(path).json()
	try {
		return S.decodeUnknownSync(AlchemyResourceState)(content)
	} catch (cause) {
		throw new Error(`Failed to parse Alchemy state file: ${path}`, { cause })
	}
}

const readStageSelector = (): StageSelector => {
	const { values } = parseArgs({
		options: { stack: { type: 'string' }, stage: { type: 'string' } },
	})
	return {
		maybeStack: Option.fromUndefinedOr(values.stack),
		maybeStage: Option.fromUndefinedOr(values.stage ?? process.env.ALCHEMY_STAGE),
	}
}

type StageResources = Readonly<{
	stageId: string
	resources: ReadonlyArray<AlchemyResourceState>
}>

export const readStageResources = async (): Promise<Result.Result<StageResources, string>> => {
	if (!existsSync(STATE_ROOT)) {
		return Result.fail(`${STATE_ROOT} not found. Run \`bun alchemy deploy\` first.`)
	}

	const selected = selectStageFiles(await findStateFilePaths(STATE_ROOT), readStageSelector())
	if (Result.isFailure(selected)) {
		return Result.fail(selected.failure)
	}

	const { stageId, paths } = selected.success
	const resources = await Promise.all(paths.map(path => readResourceState(join(STATE_ROOT, path))))

	return Result.succeed({ stageId, resources })
}
