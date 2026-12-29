import { Array, Option, Result } from 'effect'

export type StageSelector = Readonly<{
	maybeStack: Option.Option<string>
	maybeStage: Option.Option<string>
}>

type StageFiles = Readonly<{
	stageId: string
	paths: ReadonlyArray<string>
}>

const matches = (maybeExpected: Option.Option<string>, actual: string): boolean =>
	Option.match(maybeExpected, {
		onNone: () => true,
		onSome: expected => expected === actual,
	})

const toStageId = (path: string): string => path.split('/').slice(0, 2).join('/')

const describeStages = (stages: ReadonlyArray<StageFiles>): string =>
	stages.map(({ stageId }) => `  ${stageId}`).join('\n')

// `paths` are relative to the state root, laid out by Alchemy's localState as
// `<stack>/<stage>/<resource>.json`.
export const selectStageFiles = (
	paths: ReadonlyArray<string>,
	{ maybeStack, maybeStage }: StageSelector,
): Result.Result<StageFiles, string> => {
	const stages = Object.entries(Array.groupBy(paths, toStageId))
		.map(([stageId, stagePaths]): StageFiles => ({ stageId, paths: stagePaths }))
		.toSorted((a, b) => a.stageId.localeCompare(b.stageId))

	const candidates = stages.filter(({ stageId }) => {
		const [stack = '', stage = ''] = stageId.split('/')
		return matches(maybeStack, stack) && matches(maybeStage, stage)
	})

	return Array.match(candidates, {
		onEmpty: () =>
			Result.fail(
				Array.match(stages, {
					onEmpty: () => 'No deployed resources found.',
					onNonEmpty: available => `No matching stage. Available:\n${describeStages(available)}`,
				}),
			),
		onNonEmpty: ([first, ...rest]) =>
			Array.match(rest, {
				onEmpty: () => Result.succeed(first),
				onNonEmpty: () =>
					Result.fail(
						`Several stages match. Pick one with --stage (and --stack if needed):\n${describeStages(candidates)}`,
					),
			}),
	})
}
