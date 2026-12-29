import { Option, Result } from 'effect'
import { describe, expect, test } from 'vitest'

import { selectStageFiles } from './selectStage'

const select = (
	paths: ReadonlyArray<string>,
	{ stack, stage }: Readonly<{ stack?: string; stage?: string }> = {},
) =>
	selectStageFiles(paths, {
		maybeStack: Option.fromUndefinedOr(stack),
		maybeStage: Option.fromUndefinedOr(stage),
	})

const devPaths = ['App/dev/Api.json', 'App/dev/Db.json']
const livePaths = ['App/live/Api.json']

describe('selectStageFiles', () => {
	test('picks the only stage without a selector', () => {
		expect(select(devPaths)).toEqual(Result.succeed({ stageId: 'App/dev', paths: devPaths }))
	})

	test('keeps files of other stages out of the selected one', () => {
		expect(select([...livePaths, ...devPaths], { stage: 'dev' })).toEqual(
			Result.succeed({ stageId: 'App/dev', paths: devPaths }),
		)
	})

	test('refuses to guess between several stages and lists them', () => {
		expect(select([...livePaths, ...devPaths])).toEqual(
			Result.fail(
				'Several stages match. Pick one with --stage (and --stack if needed):\n  App/dev\n  App/live',
			),
		)
	})

	test('tells apart the same stage name in different stacks', () => {
		const otherPaths = ['Other/dev/Api.json']

		expect(Result.isFailure(select([...devPaths, ...otherPaths], { stage: 'dev' }))).toBe(true)
		expect(select([...devPaths, ...otherPaths], { stack: 'Other', stage: 'dev' })).toEqual(
			Result.succeed({ stageId: 'Other/dev', paths: otherPaths }),
		)
	})

	test('fails when the requested stage does not exist, even if only one does', () => {
		expect(select(devPaths, { stage: 'live' })).toEqual(
			Result.fail('No matching stage. Available:\n  App/dev'),
		)
	})

	test('fails when there are no resource files', () => {
		expect(select([])).toEqual(Result.fail('No deployed resources found.'))
	})
})
