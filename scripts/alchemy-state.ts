import { basename } from 'node:path'

import { Schema as S } from 'effect'

import { AlchemyResourceState } from '../src/extractGraph'

const STACK_OUTPUT_BASENAME = '__stack_output__.json'

export const findStateFilePaths = async (stateRoot: string): Promise<ReadonlyArray<string>> => {
	const glob = new Bun.Glob('**/*.json')
	const paths = await Array.fromAsync(glob.scan({ cwd: stateRoot, absolute: true }))
	return paths.filter(path => basename(path) !== STACK_OUTPUT_BASENAME)
}

export const readResourceState = async (path: string): Promise<AlchemyResourceState> => {
	const content: unknown = await Bun.file(path).json()
	try {
		return S.decodeUnknownSync(AlchemyResourceState)(content)
	} catch (cause) {
		throw new Error(`Failed to parse Alchemy state file: ${path}`, { cause })
	}
}
