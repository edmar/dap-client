# DAP-1 Implement JSDebug Class

A lightweight class to manage the vscode-js-debug server lifecycle. Focuses on starting/stopping the debug server and providing connection details, abstracting away the complexity of process management and port discovery.

# Functional Specifications

## Start debug server with default options

### Preconditions
- Node.js is installed and available in PATH
- vsDebugServer.js exists at js-debug/src/vsDebugServer.js
- No debug server is currently running

### Workflow
* Call `jsDebug.start()`
* JSDebug spawns node process with vsDebugServer.js
* JSDebug waits for server to print port to stdout
* Server starts successfully and emits port number
* JSDebug captures port and process info
* Returns `ServerInfo` object with port, pid, and host

### Postconditions
- Debug server process is running
- Server is listening on 127.0.0.1:<port>
- `jsDebug.isRunning()` returns `true`
- `jsDebug.getServerInfo()` returns server connection details

## Start debug server with custom configuration

### Preconditions
- Custom node path is provided (/usr/local/bin/node)
- Custom debug server path is provided
- stderr callback is configured
- No debug server is currently running

### Workflow
* Call `jsDebug.start()` with custom `JSDebugOptions`
* JSDebug uses custom node path and server path
* Server spawns with stdio pipes configured
* Server emits stderr messages during startup
* Custom stderr callback receives and logs messages
* Server emits port to stdout
* Returns `ServerInfo` object

### Postconditions
- Debug server is running with custom configuration
- stderr callback has been invoked with server messages
- Server info reflects actual port and process details

## Start fails with timeout

### Preconditions
- Debug server path points to non-existent or broken script
- Timeout is set to 5000ms
- No debug server is currently running

### Workflow
* Call `jsDebug.start()`
* JSDebug spawns process
* Server fails to emit port within timeout period
* JSDebug waits for 5000ms
* Timeout expires
* JSDebug rejects promise with timeout error
* Process is cleaned up

### Postconditions
- No debug server is running
- `jsDebug.isRunning()` returns `false`
- Promise rejects with descriptive timeout error
- No orphaned processes remain

---

# Technical Specifications

## JSDebug Class Structure

```typescript
export interface JSDebugOptions {
  nodePath?: string              // Path to node executable (default: 'node')
  debugServerPath?: string       // Path to vsDebugServer.js
  debuggerCmd?: string[]        // Alternative: custom command to start server
  onStderr?: (data: string) => void  // Callback for server stderr output
  timeout?: number              // Timeout for server start in ms (default: 30000)
}

export interface ServerInfo {
  port: number                  // Server port
  pid: number                   // Process ID
  host: string                  // Server host (always '127.0.0.1')
}

export class JSDebug {
  private serverProcess?: ChildProcess
  private serverInfo?: ServerInfo
  private options: Required<JSDebugOptions>

  constructor(options?: JSDebugOptions) {
    // Normalize options with defaults
    this.options = {
      nodePath: options?.nodePath || 'node',
      debugServerPath: options?.debugServerPath || this.resolveDefaultServerPath(),
      debuggerCmd: options?.debuggerCmd || [],
      onStderr: options?.onStderr || (() => {}),
      timeout: options?.timeout || 30000
    }
  }

  async start(): Promise<ServerInfo> {
    // 1. Spawn the debug server process
    // 2. Set up stdout/stderr/error handlers
    // 3. Wait for port to be emitted (with timeout)
    // 4. Store server info
    // 5. Return server info
  }

  async stop(): Promise<void> {
    // 1. Close stdin/stdout/stderr pipes
    // 2. Kill the process
    // 3. Clean up internal state
  }

  isRunning(): boolean {
    // Check if server process is running
  }

  getServerInfo(): ServerInfo | null {
    // Return current server info or null
  }

  private spawnServer(): ChildProcess {
    // Spawn using either debuggerCmd or nodePath + debugServerPath
  }

  private waitForPort(): Promise<number> {
    // Wait for stdout to emit port number, with timeout
  }

  private setupProcessHandlers(): void {
    // Set up stdout, stderr, and error event handlers
  }

  private cleanup(): void {
    // Internal cleanup of process handles and pipes
  }

  private resolveDefaultServerPath(): string {
    // Resolve default path to vsDebugServer.js
  }
}
```

## Implementation Details

### Port Discovery
- Server prints port as first line to stdout
- Port is an integer (e.g., "45678\n")
- Must handle partial chunks and buffer data until newline
- Use parseInt() to parse port number

### Process Management
- Use `child_process.spawn()` for process creation
- Configure stdio as `['ignore', 'pipe', 'pipe']`
- Close all pipes before killing process to prevent resource leaks
- Handle process errors and exit events

### Timeout Handling
- Use Promise.race() pattern with timeout Promise
- If timeout occurs, cleanup process and reject
- Default timeout: 30000ms (30 seconds)

### Error Scenarios
- Server script not found: Spawn error
- Server fails to start: Timeout error
- Server crashes immediately: Exit event with error code
- Port parsing fails: Invalid data error

## Usage Example

```typescript
const debugServer = new JSDebug({
  debugServerPath: './js-debug/src/vsDebugServer.js',
  onStderr: (data) => console.error('Server error:', data),
  timeout: 10000
})

try {
  // Start the server
  const info = await debugServer.start()
  console.log(`Server running on ${info.host}:${info.port}`)

  // Use the port to connect a DebugClient
  const client = new DebugClient('node', '', 'pwa-node')
  await client.start(info.port)

  // ... debugging operations ...

} finally {
  // Clean shutdown
  await debugServer.stop()
}
```

## Tasks

- [ ] Create JSDebug class foundation
  - [ ] Create `src/js-debug.ts` file
  - [ ] Define `JSDebugOptions` interface
  - [ ] Define `ServerInfo` interface
  - [ ] Implement constructor with options normalization
  - [ ] Add private properties for process and server info
- [ ] Implement server lifecycle methods
  - [ ] Implement `start()` method
  - [ ] Implement `stop()` method
  - [ ] Implement `isRunning()` method
  - [ ] Implement `getServerInfo()` method
- [ ] Implement process management
  - [ ] Create `spawnServer()` private method
  - [ ] Create `setupProcessHandlers()` private method
  - [ ] Create `cleanup()` private method
  - [ ] Handle process errors and exit events
- [ ] Implement port discovery
  - [ ] Create `waitForPort()` private method
  - [ ] Parse stdout data for port number
  - [ ] Handle partial chunks and buffering
  - [ ] Implement timeout mechanism using Promise.race()
- [ ] Add helper methods
  - [ ] Implement `resolveDefaultServerPath()` to find vsDebugServer.js
  - [ ] Add validation for options
  - [ ] Handle stderr callback invocation
- [ ] Write tests
  - [ ] Test: Start debug server with default options
  - [ ] Test: Start debug server with custom configuration
  - [ ] Test: Start fails with timeout
  - [ ] Test: Stop server gracefully
  - [ ] Test: isRunning() returns correct status
  - [ ] Test: getServerInfo() returns correct data
  - [ ] Test: Multiple start() calls throw error
- [ ] Refactor existing code
  - [ ] Extract server management from LineByLineDebugger
  - [ ] Update LineByLineDebugger to use JSDebug class
  - [ ] Update tests to use new structure
