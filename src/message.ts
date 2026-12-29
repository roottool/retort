import { Schema as S } from 'effect'
import { UiSchema } from 'effect/ui'

// MESSAGE

export const Message = UiSchema.TaggedEnum({
	ClickedNode: { id: S.String },
})
export type Message = typeof Message.Type
