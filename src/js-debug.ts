import { spawn, ChildProcess } from 'child_process'
import * as path from 'path'
import { fileURLToPath } from 'url'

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
    if (this.serverProcess) {
      throw new Error('Debug server is already running. Call stop() first.')
    }

    // Spawn the debug server process
    this.serverProcess = this.spawnServer()

    // Set up process handlers
    this.setupProcessHandlers()

    try {
      // Wait for port to be emitted (with timeout)
      const port = await this.waitForPort()

      // Store server info
      this.serverInfo = {
        port,
        pid: this.serverProcess.pid!,
        host: '127.0.0.1'
      }

      return this.serverInfo
    } catch (error) {
      // If start fails, cleanup
      this.cleanup()
      throw error
    }
  }

  async stop(): Promise<void> {
    if (!this.serverProcess) {
      return
    }

    // Close pipes before killing to prevent resource leaks
    if (this.serverProcess.stdin) {
      this.serverProcess.stdin.end()
    }
    if (this.serverProcess.stdout) {
      this.serverProcess.stdout.destroy()
    }
    if (this.serverProcess.stderr) {
      this.serverProcess.stderr.destroy()
    }

    // Kill the process
    this.serverProcess.kill('SIGTERM')

    // Wait a bit for graceful shutdown
    await new Promise(resolve => setTimeout(resolve, 100))

    // Force kill if still running
    if (this.serverProcess && !this.serverProcess.killed) {
      this.serverProcess.kill('SIGKILL')
    }

    this.cleanup()
  }

  isRunning(): boolean {
    return this.serverProcess !== undefined &&
           !this.serverProcess.killed &&
           this.serverProcess.exitCode === null
  }

  getServerInfo(): ServerInfo | null {
    return this.serverInfo || null
  }

  private spawnServer(): ChildProcess {
    let cmd: string
    let args: string[]

    // Use either debuggerCmd or nodePath + debugServerPath
    if (this.options.debuggerCmd.length > 0) {
      cmd = this.options.debuggerCmd[0]
      args = this.options.debuggerCmd.slice(1)
    } else {
      // Validate debugServerPath exists
      const fs = require('fs')
      if (!fs.existsSync(this.options.debugServerPath)) {
        throw new Error(
          `Debug server not found at: ${this.options.debugServerPath}. ` +
          'Did you build vscode-js-debug properly?'
        )
      }

      cmd = this.options.nodePath
      args = [this.options.debugServerPath]
    }

    // Spawn with stdio pipes
    return spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false
    })
  }

  private waitForPort(): Promise<number> {
    return new Promise((resolve, reject) => {
      if (!this.serverProcess || !this.serverProcess.stdout) {
        reject(new Error('Server process not started'))
        return
      }

      // Set up timeout
      const timeoutId = setTimeout(() => {
        reject(new Error(
          `Debug server failed to start within ${this.options.timeout}ms. ` +
          'The server may not be responding or the path may be incorrect.'
        ))
      }, this.options.timeout)

      // Buffer for partial chunks
      let buffer = ''

      // Listen for stdout data
      const onData = (data: Buffer) => {
        buffer += data.toString()

        // Check if we have a complete line
        const newlineIndex = buffer.indexOf('\n')
        if (newlineIndex !== -1) {
          const line = buffer.substring(0, newlineIndex).trim()
          const port = parseInt(line, 10)

          if (!isNaN(port)) {
            clearTimeout(timeoutId)
            this.serverProcess!.stdout!.removeListener('data', onData)
            resolve(port)
          } else {
            reject(new Error(`Invalid port received from server: ${line}`))
          }
        }
      }

      this.serverProcess.stdout.on('data', onData)
    })
  }

  private setupProcessHandlers(): void {
    if (!this.serverProcess) {
      return
    }

    // Handle stderr output
    if (this.serverProcess.stderr) {
      this.serverProcess.stderr.on('data', (data: Buffer) => {
        this.options.onStderr(data.toString())
      })
    }

    // Handle process errors
    this.serverProcess.on('error', (error: Error) => {
      console.error('Debug server process error:', error)
    })

    // Handle unexpected exits
    this.serverProcess.on('exit', (code: number | null, signal: string | null) => {
      if (code !== null && code !== 0) {
        console.error(`Debug server exited with code ${code}`)
      }
      if (signal) {
        console.error(`Debug server killed with signal ${signal}`)
      }
    })
  }

  private cleanup(): void {
    this.serverProcess = undefined
    this.serverInfo = undefined
  }

  private resolveDefaultServerPath(): string {
    // Try to find vsDebugServer.js relative to current working directory
    const cwdPath = path.join(process.cwd(), 'js-debug/src/vsDebugServer.js')

    // Check if it exists
    const fs = require('fs')
    if (fs.existsSync(cwdPath)) {
      return cwdPath
    }

    // If not found, return the cwd path anyway (will error on spawn with helpful message)
    return cwdPath
  }
}
