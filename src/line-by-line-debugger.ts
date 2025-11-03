import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { JSDebug } from './js-debug'

interface DebuggerOptions {
  program: string
  cwd?: string
  stopOnEntry?: boolean
}

class LineByLineDebugger {
  private jsDebug: JSDebug
  private dc?: DebugClient
  private threadId?: number

  constructor(debugServerPath?: string) {
    this.jsDebug = new JSDebug({
      debugServerPath,
      onStderr: (data) => console.error('Server stderr:', data)
    })
  }

  async start(): Promise<void> {
    console.log('Starting debug server...')

    // Start debug server using JSDebug
    const serverInfo = await this.jsDebug.start()

    console.log(`Debug server started on port ${serverInfo.port}`)

    // Initialize debug client
    this.dc = new DebugClient('node', '', 'pwa-node')
    await this.dc.start(serverInfo.port)
  }

  async launch(options: DebuggerOptions): Promise<void> {
    if (!this.dc) {
      throw new Error('Debugger not started. Call start() first.')
    }

    const absoluteProgram = path.resolve(options.program)
    const absoluteCwd = options.cwd ? path.resolve(options.cwd) : process.cwd()

    console.log(`\nLaunching program: ${absoluteProgram}`)
    console.log(`Working directory: ${absoluteCwd}\n`)

    // Initialize
    await this.dc.initializeRequest()
    await this.dc.waitForEvent('initialized')

    // Set breakpoint at line 1 to start debugging from the beginning
    const breakpointResponse = await this.dc.setBreakpointsRequest({
      source: { path: absoluteProgram },
      breakpoints: [{ line: 1 }]
    })

    if (!breakpointResponse.body.breakpoints[0].verified) {
      console.warn('Warning: Breakpoint at line 1 was not verified')
    }

    // Configuration done
    await this.dc.configurationDoneRequest()

    // Launch
    await this.dc.launchRequest({
      type: 'pwa-node',
      request: 'launch',
      name: 'LineByLineDebug',
      program: absoluteProgram,
      cwd: absoluteCwd
    } as any)

    console.log('Program launched successfully\n')

    // Wait for the stopped event at breakpoint
    const stoppedEvent = await this.dc.waitForEvent('stopped', 10000)
    console.log(`Stopped: ${stoppedEvent.body.reason}\n`)

    // Get thread ID
    const threadsResponse = await this.dc.threadsRequest()
    if (threadsResponse.body.threads.length === 0) {
      throw new Error('No threads found')
    }

    this.threadId = threadsResponse.body.threads[0].id
    console.log(`Thread ID: ${this.threadId}\n`)
  }

  async getCurrentLocation(): Promise<{ file: string; line: number; column: number; function: string }> {
    if (!this.dc || !this.threadId) {
      throw new Error('Debugger not launched')
    }

    const stackResponse = await this.dc.stackTraceRequest({ threadId: this.threadId })
    const frame = stackResponse.body.stackFrames[0]

    return {
      file: frame.source?.path || frame.source?.name || 'unknown',
      line: frame.line,
      column: frame.column,
      function: frame.name
    }
  }

  async getVariables(): Promise<Array<{ name: string; value: string; type: string }>> {
    if (!this.dc || !this.threadId) {
      throw new Error('Debugger not launched')
    }

    const stackResponse = await this.dc.stackTraceRequest({ threadId: this.threadId })
    const frameId = stackResponse.body.stackFrames[0].id

    // Get scopes
    const scopesResponse = await this.dc.scopesRequest({ frameId })

    const allVariables: Array<{ name: string; value: string; type: string }> = []

    // Get variables from all scopes
    for (const scope of scopesResponse.body.scopes) {
      if (scope.variablesReference > 0) {
        const variablesResponse = await this.dc.variablesRequest({
          variablesReference: scope.variablesReference
        })

        for (const variable of variablesResponse.body.variables) {
          allVariables.push({
            name: variable.name,
            value: variable.value,
            type: variable.type || 'unknown'
          })
        }
      }
    }

    return allVariables
  }

  async stepNext(): Promise<void> {
    if (!this.dc || !this.threadId) {
      throw new Error('Debugger not launched')
    }

    await this.dc.nextRequest({ threadId: this.threadId })
    await this.dc.waitForEvent('stopped')
  }

  async stepIn(): Promise<void> {
    if (!this.dc || !this.threadId) {
      throw new Error('Debugger not launched')
    }

    await this.dc.stepInRequest({ threadId: this.threadId })
    await this.dc.waitForEvent('stopped')
  }

  async stepOut(): Promise<void> {
    if (!this.dc || !this.threadId) {
      throw new Error('Debugger not launched')
    }

    await this.dc.stepOutRequest({ threadId: this.threadId })
    await this.dc.waitForEvent('stopped')
  }

  async continue(): Promise<void> {
    if (!this.dc || !this.threadId) {
      throw new Error('Debugger not launched')
    }

    await this.dc.continueRequest({ threadId: this.threadId })
  }

  async printCurrentState(): Promise<void> {
    const location = await this.getCurrentLocation()
    const variables = await this.getVariables()

    console.log('─'.repeat(80))
    console.log(`📍 Location: ${location.function}`)
    console.log(`   File: ${path.basename(location.file)}:${location.line}:${location.column}`)
    console.log()
    console.log('📦 Variables:')
    if (variables.length === 0) {
      console.log('   (no variables in scope)')
    } else {
      for (const v of variables) {
        console.log(`   ${v.name} = ${v.value} (${v.type})`)
      }
    }
    console.log('─'.repeat(80))
    console.log()
  }

  async stop(): Promise<void> {
    if (this.dc) {
      try {
        await this.dc.disconnectRequest()
      } catch (e) {
        // Ignore disconnect errors
      }
      await this.dc.stop()
    }

    await this.jsDebug.stop()
  }
}

// Example usage
async function main() {
  const debugServerPath = path.join(process.cwd(), 'js-debug/src/vsDebugServer.js')
  const dbg = new LineByLineDebugger(debugServerPath)

  try {
    // Start the debug server
    await dbg.start()

    // Launch the program
    await dbg.launch({
      program: 'test/fixtures/simple-program.js',
      cwd: process.cwd(),
      stopOnEntry: true
    })

    // Step through the program
    await dbg.printCurrentState()

    console.log('⏭️  Stepping to next line...\n')
    await dbg.stepNext()
    await dbg.printCurrentState()

    console.log('⏭️  Stepping to next line...\n')
    await dbg.stepNext()
    await dbg.printCurrentState()

    console.log('⏭️  Stepping to next line...\n')
    await dbg.stepNext()
    await dbg.printCurrentState()

    console.log('⏭️  Stepping to next line...\n')
    await dbg.stepNext()
    await dbg.printCurrentState()

    console.log('▶️  Continuing to end...\n')
    await dbg.continue()

    // Wait a bit for program to finish
    await new Promise(resolve => setTimeout(resolve, 1000))

  } catch (error) {
    console.error('Error:', error)
  } finally {
    await dbg.stop()
    console.log('\n✅ Debugging session ended')
  }
}

// Run if executed directly
if (import.meta.main) {
  main().catch(console.error)
}

export { LineByLineDebugger, DebuggerOptions }
