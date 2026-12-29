import { Effect, Layer } from 'effect'
import { BrowserHost } from 'effect/ui/html'

import { App } from './main'

BrowserHost.mount(App, {}, document.getElementById('root')!).pipe(Layer.launch, Effect.runFork)
