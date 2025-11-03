# DAPClient Class Proposal

## Overview
A production-ready Debug Adapter Protocol (DAP) client implementation in TypeScript. Provides a clean, type-safe API for connecting to any DAP server and performing debugging operations. Works in conjunction with JSDebug class for managing vscode-js-debug server lifecycle.

## Architecture
```
┌──────────────┐      start()       ┌──────────┐
│   JSDebug    │ ───────────────> │ DAP Server │
│   (manages   │                    │  (vscode-  │
│   lifecycle) │                    │  js-debug) │
└──────────────┘                    └──────────────┘
        │                                   ▲
        │ getServerInfo()                   │ TCP connection
        │ { host, port }                    │ (DAP protocol)
        ▼                                   │
┌──────────────┐    connect()       ┌──────────────┐
│  Your Code   │ ───────────> │  DAPClient   │ ─────┘
└──────────────┘                    └──────────────┘
```

## Key Design Principles

1. **Protocol Purity**: Implements DAP specification faithfully using @vscode/debugprotocol types
2. **Server Agnostic**: Works with any DAP server (not just vscode-js-debug)
3. **Production Ready**: Not a test utility like DebugClient - built for real applications
4. **Type Safety**: Full TypeScript generics for request/response types
5. **Event-Driven**: Robust event handling with typed event emitters
6. **Low-Level Control**: Exposes protocol details while providing convenience methods

## Functional Specifications

### Connect to DAP server and initialize

#### Preconditions
- DAP server is running and listening on a port
- Server host and port are known (e.g., from JSDebug.getServerInfo())
- No existing connection is active

#### Workflow
* Create DAPClient instance with optional configuration
* Call `client.connect(host, port)`
* DAPClient establishes TCP connection to server
* Call `client.initialize(clientCapabilities)`
* Server responds with adapter capabilities
* Server emits 'initialized' event
* Client is ready for configuration (breakpoints, etc.)

#### Postconditions
- TCP connection is established
- DAP handshake is complete
- Client has received server capabilities
- 'initialized' event has been received
- Client can send configuration requests

### Launch a debug session

#### Preconditions
- Client is connected and initialized
- Configuration is complete (breakpoints set, etc.)
- configurationDone request has been sent

#### Workflow
* Call `client.launch(launchConfig)`
* Client sends 'launch' request with configuration
* Server starts debuggee process
* Server may emit various events (thread, output, etc.)
* Server emits 'stopped' event if stopOnEntry is true
* Returns launch response

#### Postconditions
- Debuggee program is running or stopped at entry
- Thread events have been received
- Client can send execution/inspection requests

### Set breakpoints and handle stop events

#### Preconditions
- Client is initialized
- Source file path is known
- Line numbers for breakpoints are determined

#### Workflow
* Call `client.setBreakpoints(source, breakpoints[])`
* Client sends 'setBreakpoints' request
* Server validates and sets breakpoints
* Returns actual breakpoint locations (may differ from requested)
* During execution, program hits breakpoint
* Server emits 'stopped' event with reason 'breakpoint'
* Client receives event and can inspect state

#### Postconditions
- Breakpoints are set in the adapter
- Actual breakpoint locations are known
- When hit, stopped event provides threadId and reason
- Client can inspect stack/variables at breakpoint

### Step through code

#### Preconditions
- Program is stopped (stopped event received)
- Thread ID is known from stopped event
- Client wants to execute next line

#### Workflow
* Call `client.next(threadId)` for step over
* Client sends 'next' request
* Server executes one line in current function
* Server emits 'stopped' event with reason 'step'
* Returns next response
* Client can inspect new state

#### Postconditions
- Program executed one line of code
- Program is stopped at next line
- New stopped event received with reason 'step'
- Stack frame reflects new location

### Inspect variables at current location

#### Preconditions
- Program is stopped
- Thread ID is known
- Stack frame ID is obtained via stackTrace request

#### Workflow
* Call `client.stackTrace(threadId)`
* Get stack frames with IDs
* Call `client.scopes(frameId)`
* Get scope references (locals, globals, etc.)
* Call `client.variables(scopeVariablesReference)`
* Receive variable list with names, values, types
* For complex variables, recursively fetch child variables

#### Postconditions
- Stack trace is retrieved
- Scopes are identified
- Variables are fetched with current values
- Nested structures can be expanded

### Handle output events from debuggee

#### Preconditions
- Debug session is active
- Debuggee program produces console output
- Client has registered 'output' event handler

#### Workflow
* Debuggee calls console.log() or writes to stdout
* Server captures output
* Server emits 'output' event with category and data
* Client's event handler receives output event
* Client displays or logs the output

#### Postconditions
- Output events are received in real-time
- Client has access to category (stdout, stderr, console)
- Output text is available to display to user

### Disconnect and cleanup

#### Preconditions
- Client is connected to server
- Debug session may be active
- User wants to end debugging

#### Workflow
* Call `client.disconnect()`
* Client sends 'disconnect' request
* Server terminates debuggee process
* Server closes connection
* Client closes TCP socket
* Returns disconnect response

#### Postconditions
- Debuggee process is terminated
- TCP connection is closed
- Client is in disconnected state
- Resources are cleaned up

---

# Technical Specifications

## DAPClient Class Structure

```typescript
import { DebugProtocol } from '@vscode/debugprotocol'
import { EventEmitter } from 'events'
import * as net from 'net'

export interface DAPClientOptions {
  timeout?: number              // Request timeout in ms (default: 5000)
  logProtocol?: boolean        // Log all protocol messages
  onProtocolMessage?: (message: ProtocolMessage) => void
}

export interface ConnectionInfo {
  host: string
  port: number
  connected: boolean
}

export class DAPClient extends EventEmitter {
  private socket?: net.Socket
  private connectionInfo?: ConnectionInfo
  private sequence: number = 1
  private pendingRequests: Map<number, PendingRequest> = new Map()
  private options: Required<DAPClientOptions>
  private messageBuffer: string = ''
  private capabilities?: DebugProtocol.Capabilities

  constructor(options?: DAPClientOptions)

  // Connection Management
  async connect(host: string, port: number): Promise<void>
  async disconnect(terminateDebuggee?: boolean): Promise<DebugProtocol.DisconnectResponse>
  isConnected(): boolean
  getConnectionInfo(): ConnectionInfo | null

  // DAP Lifecycle
  async initialize(args: DebugProtocol.InitializeRequestArguments): Promise<DebugProtocol.InitializeResponse>
  async launch(args: DebugProtocol.LaunchRequestArguments): Promise<DebugProtocol.LaunchResponse>
  async attach(args: DebugProtocol.AttachRequestArguments): Promise<DebugProtocol.AttachResponse>
  async configurationDone(): Promise<DebugProtocol.ConfigurationDoneResponse>
  async terminate(restart?: boolean): Promise<DebugProtocol.TerminateResponse>
  async restart(): Promise<DebugProtocol.RestartResponse>

  // Breakpoints
  async setBreakpoints(args: DebugProtocol.SetBreakpointsArguments): Promise<DebugProtocol.SetBreakpointsResponse>
  async setFunctionBreakpoints(args: DebugProtocol.SetFunctionBreakpointsArguments): Promise<DebugProtocol.SetFunctionBreakpointsResponse>
  async setExceptionBreakpoints(args: DebugProtocol.SetExceptionBreakpointsArguments): Promise<DebugProtocol.SetExceptionBreakpointsResponse>
  async setDataBreakpoints(args: DebugProtocol.SetDataBreakpointsArguments): Promise<DebugProtocol.SetDataBreakpointsResponse>

  // Execution Control
  async continue(threadId: number, singleThread?: boolean): Promise<DebugProtocol.ContinueResponse>
  async next(threadId: number, granularity?: DebugProtocol.SteppingGranularity): Promise<DebugProtocol.NextResponse>
  async stepIn(threadId: number, targetId?: number): Promise<DebugProtocol.StepInResponse>
  async stepOut(threadId: number, granularity?: DebugProtocol.SteppingGranularity): Promise<DebugProtocol.StepOutResponse>
  async stepBack(threadId: number, granularity?: DebugProtocol.SteppingGranularity): Promise<DebugProtocol.StepBackResponse>
  async pause(threadId: number): Promise<DebugProtocol.PauseResponse>
  async reverseContinue(threadId: number, singleThread?: boolean): Promise<DebugProtocol.ReverseContinueResponse>

  // Inspection
  async threads(): Promise<DebugProtocol.ThreadsResponse>
  async stackTrace(args: DebugProtocol.StackTraceArguments): Promise<DebugProtocol.StackTraceResponse>
  async scopes(args: DebugProtocol.ScopesArguments): Promise<DebugProtocol.ScopesResponse>
  async variables(args: DebugProtocol.VariablesArguments): Promise<DebugProtocol.VariablesResponse>
  async source(args: DebugProtocol.SourceArguments): Promise<DebugProtocol.SourceResponse>
  async evaluate(args: DebugProtocol.EvaluateArguments): Promise<DebugProtocol.EvaluateResponse>

  // Generic Request
  async sendRequest<T extends DebugProtocol.Response>(
    command: string,
    args?: any
  ): Promise<T>

  // Event Handling (via EventEmitter)
  // Events: 'initialized', 'stopped', 'continued', 'exited', 'terminated',
  //         'thread', 'output', 'breakpoint', 'module', 'loadedSource',
  //         'process', 'capabilities', 'progressStart', 'progressUpdate',
  //         'progressEnd', 'invalidated', 'memory'

  // Utility
  getCapabilities(): DebugProtocol.Capabilities | null
  waitForEvent(eventName: string, timeout?: number): Promise<any>

  // Private Methods
  private sendMessage(message: ProtocolMessage): void
  private handleMessage(message: ProtocolMessage): void
  private handleResponse(response: DebugProtocol.Response): void
  private handleEvent(event: DebugProtocol.Event): void
  private parseMessages(data: Buffer): void
  private buildRequest<T extends DebugProtocol.Request>(command: string, args?: any): T
  private cleanup(): void
}

interface PendingRequest {
  command: string
  resolve: (response: any) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

type ProtocolMessage = DebugProtocol.Request | DebugProtocol.Response | DebugProtocol.Event
```

## Protocol Implementation Details

### Message Format (Base Protocol)

DAP uses a two-part message format:
```
Content-Length: 119\r\n
\r\n
{JSON content}
```

**Header**:
- `Content-Length: <number>` - Byte length of JSON content
- Must be followed by `\r\n\r\n`

**Body**:
- JSON object representing Request, Response, or Event

### Sequence Numbers

Every message has a `seq` field:
- Client maintains incrementing sequence counter
- Responses include `request_seq` linking back to request
- Events have their own sequence numbers

Example:
```typescript
private buildRequest<T>(command: string, args?: any): T {
  const seq = this.sequence++
  return {
    seq,
    type: 'request',
    command,
    arguments: args
  } as T
}
```

### Request/Response Correlation

Use a Map to track pending requests:
```typescript
private pendingRequests: Map<number, PendingRequest> = new Map()

async sendRequest<T>(command: string, args?: any): Promise<T> {
  const request = this.buildRequest(command, args)

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      this.pendingRequests.delete(request.seq)
      reject(new Error(`Request timeout: ${command}`))
    }, this.options.timeout)

    this.pendingRequests.set(request.seq, {
      command,
      resolve,
      reject,
      timer
    })

    this.sendMessage(request)
  })
}

private handleResponse(response: DebugProtocol.Response): void {
  const pending = this.pendingRequests.get(response.request_seq)
  if (!pending) return

  clearTimeout(pending.timer)
  this.pendingRequests.delete(response.request_seq)

  if (response.success) {
    pending.resolve(response)
  } else {
    pending.reject(new Error(response.message || 'Request failed'))
  }
}
```

### Message Parsing

Handle partial messages and buffer incomplete data:
```typescript
private parseMessages(data: Buffer): void {
  this.messageBuffer += data.toString('utf-8')

  while (true) {
    // Look for Content-Length header
    const headerMatch = this.messageBuffer.match(/Content-Length: (\d+)\r\n\r\n/)
    if (!headerMatch) break

    const contentLength = parseInt(headerMatch[1], 10)
    const headerLength = headerMatch[0].length
    const messageStart = headerMatch.index! + headerLength
    const messageEnd = messageStart + contentLength

    // Check if we have the full message
    if (this.messageBuffer.length < messageEnd) break

    // Extract and parse message
    const messageText = this.messageBuffer.substring(messageStart, messageEnd)
    const message = JSON.parse(messageText) as ProtocolMessage

    // Remove processed message from buffer
    this.messageBuffer = this.messageBuffer.substring(messageEnd)

    // Handle the message
    this.handleMessage(message)
  }
}
```

### Event Handling

Emit events using EventEmitter for client code to listen:
```typescript
private handleEvent(event: DebugProtocol.Event): void {
  // Log if enabled
  if (this.options.logProtocol) {
    console.log('EVENT:', event.event, event.body)
  }

  // Emit generic 'event' with the event object
  this.emit('event', event)

  // Emit specific event by name (e.g., 'stopped', 'output')
  this.emit(event.event, event.body)
}
```

### Connection Management

```typescript
async connect(host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    this.socket = net.createConnection({ host, port })

    this.socket.on('connect', () => {
      this.connectionInfo = { host, port, connected: true }
      this.socket!.on('data', (data) => this.parseMessages(data))
      resolve()
    })

    this.socket.on('error', (err) => {
      if (!this.connectionInfo) {
        reject(err)
      } else {
        this.emit('error', err)
      }
    })

    this.socket.on('close', () => {
      this.cleanup()
      this.emit('close')
    })
  })
}

private cleanup(): void {
  // Clear all pending requests
  for (const [seq, pending] of this.pendingRequests) {
    clearTimeout(pending.timer)
    pending.reject(new Error('Connection closed'))
  }
  this.pendingRequests.clear()

  // Update state
  if (this.connectionInfo) {
    this.connectionInfo.connected = false
  }

  // Close socket
  this.socket?.destroy()
  this.socket = undefined
}
```

### Helper: waitForEvent

Useful for waiting for specific events (like 'initialized'):
```typescript
async waitForEvent(eventName: string, timeout: number = 5000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      this.removeListener(eventName, handler)
      reject(new Error(`Timeout waiting for event: ${eventName}`))
    }, timeout)

    const handler = (body: any) => {
      clearTimeout(timer)
      resolve(body)
    }

    this.once(eventName, handler)
  })
}
```

## Usage Example

### Basic Debug Session

```typescript
import { DAPClient } from './dap-client'
import { JSDebug } from './js-debug'
import * as path from 'path'

async function debugProgram() {
  // 1. Start the debug server
  const server = new JSDebug({
    debugServerPath: './js-debug/src/vsDebugServer.js'
  })

  const serverInfo = await server.start()
  console.log(`Server running on ${serverInfo.host}:${serverInfo.port}`)

  // 2. Create and connect DAP client
  const client = new DAPClient({
    logProtocol: true
  })

  await client.connect(serverInfo.host, serverInfo.port)

  try {
    // 3. Initialize
    await client.initialize({
      clientID: 'my-debugger',
      clientName: 'My Debugger',
      adapterID: 'pwa-node',
      pathFormat: 'path',
      linesStartAt1: true,
      columnsStartAt1: true,
      supportsVariableType: true,
      supportsVariablePaging: false,
      supportsRunInTerminalRequest: false,
      locale: 'en-US'
    })

    // Wait for initialized event
    await client.waitForEvent('initialized')

    // 4. Set breakpoints
    const breakpointsResponse = await client.setBreakpoints({
      source: { path: path.resolve(__dirname, 'test.js') },
      breakpoints: [
        { line: 5 },
        { line: 10 }
      ]
    })

    console.log('Breakpoints set:', breakpointsResponse.body.breakpoints)

    // 5. Configuration done
    await client.configurationDone()

    // 6. Launch program
    await client.launch({
      type: 'pwa-node',
      request: 'launch',
      name: 'Debug Test',
      program: path.resolve(__dirname, 'test.js'),
      cwd: __dirname,
      console: 'internalConsole',
      sourceMaps: true
    })

    // 7. Handle events
    client.on('output', (event) => {
      console.log(`[${event.category}] ${event.output}`)
    })

    client.on('stopped', async (event) => {
      console.log(`Stopped: ${event.reason}`)

      // Get thread
      const threads = await client.threads()
      const threadId = threads.body.threads[0].id

      // Get stack trace
      const stack = await client.stackTrace({
        threadId,
        startFrame: 0,
        levels: 1
      })

      const frame = stack.body.stackFrames[0]
      console.log(`At ${frame.source?.path}:${frame.line}`)

      // Get variables
      const scopes = await client.scopes({ frameId: frame.id })
      for (const scope of scopes.body.scopes) {
        const vars = await client.variables({
          variablesReference: scope.variablesReference
        })
        console.log(`${scope.name}:`, vars.body.variables)
      }

      // Continue execution
      await client.continue(threadId)
    })

    client.on('terminated', () => {
      console.log('Program terminated')
    })

    // Wait for termination
    await client.waitForEvent('terminated', 30000)

  } finally {
    // 8. Cleanup
    await client.disconnect()
    await server.stop()
  }
}

debugProgram().catch(console.error)
```

### Step-by-Step Debugging

```typescript
// After hitting a breakpoint
client.on('stopped', async (event) => {
  if (event.reason !== 'breakpoint' && event.reason !== 'step') return

  const threads = await client.threads()
  const threadId = threads.body.threads[0].id

  // Get current location
  const stack = await client.stackTrace({ threadId })
  const frame = stack.body.stackFrames[0]
  console.log(`Stopped at ${frame.name} (${frame.source?.path}:${frame.line})`)

  // Step over next line
  await client.next(threadId)
  // Or step into
  // await client.stepIn(threadId)
  // Or step out
  // await client.stepOut(threadId)
})
```

### Evaluate Expressions

```typescript
// While stopped at a breakpoint
const threads = await client.threads()
const threadId = threads.body.threads[0].id

const stack = await client.stackTrace({ threadId })
const frameId = stack.body.stackFrames[0].id

// Evaluate an expression in the current context
const result = await client.evaluate({
  expression: 'x + y',
  frameId,
  context: 'watch'
})

console.log(`Result: ${result.body.result}`)
```

## Key Differences from DebugClient

| Feature | DebugClient (test support) | DAPClient (production) |
|---------|---------------------------|------------------------|
| Purpose | Testing debug adapters | Production debugging |
| Protocol | Spawns adapter as subprocess | Connects to TCP server |
| Events | Basic event waiting | Full EventEmitter support |
| Types | Limited generics | Full DebugProtocol types |
| Flexibility | Test-focused shortcuts | Low-level protocol access |
| Dependencies | Requires adapter path | Works with any DAP server |

## Implementation Notes

1. **Error Handling**
   - Request timeouts should be configurable
   - Failed responses should include error message from adapter
   - Connection errors should be emitted as events

2. **Type Safety**
   - Use DebugProtocol namespace from @vscode/debugprotocol
   - Provide generic sendRequest for custom commands
   - Event payloads should be properly typed

3. **Protocol Compliance**
   - Strictly follow DAP specification
   - Handle all message types (request, response, event)
   - Support optional protocol features (reverse requests)

4. **Performance**
   - Reuse single TCP connection for all requests
   - Efficient message buffering and parsing
   - No unnecessary JSON parsing

5. **Debugging**
   - Optional protocol message logging
   - Callback for all protocol messages
   - Clear error messages with context

## Tasks

- [ ] Create DAPClient class foundation
  - [ ] Create `src/dap-client.ts` file
  - [ ] Define `DAPClientOptions` interface
  - [ ] Define `ConnectionInfo` interface
  - [ ] Set up EventEmitter inheritance
  - [ ] Add private properties (socket, sequence, pendingRequests, etc.)
  - [ ] Implement constructor with options normalization

- [ ] Implement base protocol
  - [ ] Implement message formatting (Content-Length header + JSON)
  - [ ] Implement message parsing with buffering
  - [ ] Implement sequence number generation
  - [ ] Implement request building helper
  - [ ] Implement generic `sendRequest<T>` method
  - [ ] Implement request/response correlation with Map

- [ ] Implement connection management
  - [ ] Implement `connect(host, port)` with TCP socket
  - [ ] Implement socket event handlers (data, error, close)
  - [ ] Implement `disconnect()` with cleanup
  - [ ] Implement `isConnected()` status check
  - [ ] Implement `getConnectionInfo()` getter
  - [ ] Implement `cleanup()` private method

- [ ] Implement message handling
  - [ ] Implement `handleMessage()` dispatcher
  - [ ] Implement `handleResponse()` with promise resolution
  - [ ] Implement `handleEvent()` with EventEmitter
  - [ ] Implement timeout handling for requests
  - [ ] Handle connection close during pending requests

- [ ] Implement DAP lifecycle methods
  - [ ] Implement `initialize(args)` request
  - [ ] Implement `launch(args)` request
  - [ ] Implement `attach(args)` request
  - [ ] Implement `configurationDone()` request
  - [ ] Implement `terminate(restart)` request
  - [ ] Implement `restart()` request
  - [ ] Store and expose capabilities from initialize response

- [ ] Implement breakpoint methods
  - [ ] Implement `setBreakpoints(args)` request
  - [ ] Implement `setFunctionBreakpoints(args)` request
  - [ ] Implement `setExceptionBreakpoints(args)` request
  - [ ] Implement `setDataBreakpoints(args)` request

- [ ] Implement execution control methods
  - [ ] Implement `continue(threadId, singleThread)` request
  - [ ] Implement `next(threadId, granularity)` request
  - [ ] Implement `stepIn(threadId, targetId)` request
  - [ ] Implement `stepOut(threadId, granularity)` request
  - [ ] Implement `stepBack(threadId, granularity)` request
  - [ ] Implement `pause(threadId)` request
  - [ ] Implement `reverseContinue(threadId, singleThread)` request

- [ ] Implement inspection methods
  - [ ] Implement `threads()` request
  - [ ] Implement `stackTrace(args)` request
  - [ ] Implement `scopes(args)` request
  - [ ] Implement `variables(args)` request
  - [ ] Implement `source(args)` request
  - [ ] Implement `evaluate(args)` request

- [ ] Implement utility methods
  - [ ] Implement `waitForEvent(eventName, timeout)` helper
  - [ ] Implement `getCapabilities()` getter
  - [ ] Add protocol logging support
  - [ ] Add custom protocol message callback

- [ ] Write comprehensive tests
  - [ ] Test: Connect to DAP server and disconnect
  - [ ] Test: Initialize handshake and capabilities exchange
  - [ ] Test: Launch debug session
  - [ ] Test: Set breakpoints and receive verified breakpoints
  - [ ] Test: Handle stopped events
  - [ ] Test: Execute step commands (next, stepIn, stepOut)
  - [ ] Test: Inspect stack trace and variables
  - [ ] Test: Continue execution
  - [ ] Test: Handle output events
  - [ ] Test: Request timeout handling
  - [ ] Test: Connection error handling
  - [ ] Test: Message parsing with partial data
  - [ ] Test: Multiple concurrent requests
  - [ ] Test: Event emission and waitForEvent

- [ ] Integration with JSDebug
  - [ ] Create integration test using JSDebug + DAPClient
  - [ ] Verify server lifecycle management
  - [ ] Test full debug workflow end-to-end
  - [ ] Document usage patterns

- [ ] Documentation
  - [ ] Add JSDoc comments to all public methods
  - [ ] Document event types and payloads
  - [ ] Create usage examples for common scenarios
  - [ ] Document error handling patterns
  - [ ] Add TypeScript type documentation

- [ ] Refactoring existing code (optional)
  - [ ] Create adapter layer for DebugClient compatibility
  - [ ] Update LineByLineDebugger to use DAPClient
  - [ ] Migrate existing tests to DAPClient
  - [ ] Compare performance vs DebugClient
