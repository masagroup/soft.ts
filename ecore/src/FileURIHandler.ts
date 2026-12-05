// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import stream from "stream"
import { EURIHandler, getURIConverterRegistry, URI, uriToFilePath } from "./internal.js"

function readableNodeStreamToWebStream(stream: stream.Readable): ReadableStream {
    return new ReadableStream({
        async pull(controller) {
            for await (const chunk of stream) {
                controller.enqueue(new Uint8Array(chunk))
            }
            controller.close()
        }
    })
}

// a save to a file, written to a temporary file first: commit replaces the target with it, discard
// removes it and leaves the target as it was
interface FileSave {
    commit(): Promise<void>
    discard(): Promise<void>
}

function writableNodeStreamToWebStream(stream: stream.Writable, save: FileSave): WritableStream {
    // the first error of the stream, kept from its creation: an 'error' event without listener
    // would be thrown as an uncaught exception
    let streamError: unknown = undefined
    stream.on("error", (err) => {
        streamError ??= err
    })
    // a failed write errors the web stream, whose abort then does not reach this sink: the
    // temporary file is removed here
    const fail = async (err: unknown) => {
        stream.destroy()
        await save.discard()
        throw err
    }
    return new WritableStream({
        async write(chunk) {
            try {
                await new Promise<void>((resolve, reject) => {
                    if (streamError) return reject(streamError)
                    stream.write(chunk, (err) => (err ? reject(err) : resolve()))
                })
            } catch (err) {
                await fail(err)
            }
        },
        async close() {
            // once the data has been flushed to the temporary file, it replaces the target
            try {
                await new Promise<void>((resolve, reject) => {
                    if (streamError) return reject(streamError)
                    stream.once("error", reject)
                    stream.end(() => resolve())
                })
            } catch (err) {
                await fail(err)
            }
            await save.commit()
        },
        async abort(err) {
            stream.destroy(err)
            await save.discard()
        }
    })
}

type FS = typeof import("fs")

// the fs module, loaded synchronously when the runtime allows it (node >= 20.16 or 22.3), else
// asynchronously: the synchronous methods of the handler fail until it is loaded
let fsModule: FS | undefined = undefined
let fsError: unknown = undefined

function loadFSSync(): FS | undefined {
    try {
        const p: any = (globalThis as any).process
        return typeof p?.getBuiltinModule === "function" ? p.getBuiltinModule("fs") : undefined
    } catch {
        return undefined
    }
}

fsModule = loadFSSync()
const fsPromise: Promise<FS | undefined> = fsModule
    ? Promise.resolve(fsModule)
    : import("fs").then(
          (m: any) => (fsModule = m.default ?? m),
          (e) => {
              fsError = e
              return undefined
          }
      )

function getFSSync(): FS {
    if (fsModule) {
        return fsModule
    }
    if (fsError) {
        throw new Error(`file system is not supported: ${fsError}`)
    }
    throw new Error("file system is not loaded yet: await a load or a save before a synchronous one")
}

async function getFS(): Promise<FS> {
    const fs = await fsPromise
    if (!fs) {
        throw new Error(`file system is not supported: ${fsError}`)
    }
    return fs
}

// the file a save replaces, and its permissions when it exists: the target of a symbolic link, so
// that the link is kept and its target replaced. A target that is not a regular file is an error.
function saveTarget(fs: FS, path: string): { target: string; mode?: number } {
    let target = path
    try {
        target = fs.realpathSync(path)
    } catch {
        // no file yet (or a dangling link): the path itself
    }
    let stats: import("fs").Stats
    try {
        stats = fs.statSync(target)
    } catch {
        return { target }
    }
    if (!stats.isFile()) {
        throw new Error(`${path} is not a regular file`)
    }
    return { target, mode: stats.mode & 0o7777 }
}

// the temporary file a save writes before it replaces the target (.<name>.<random>.tmp): in the
// folder of the target, so that a rename replaces it
function temporaryPath(target: string): string {
    const index = Math.max(target.lastIndexOf("/"), target.lastIndexOf("\\"))
    const random = Math.floor(Math.random() * 0x100000000)
        .toString(16)
        .padStart(8, "0")
    return target.slice(0, index + 1) + "." + target.slice(index + 1) + "." + random + ".tmp"
}

export class FileURIHandler implements EURIHandler {
    canHandle(uri: URI): boolean {
        return uri.scheme == "file" || (!uri.scheme && !uri.host && !uri.query)
    }

    // a file that cannot be opened, a missing one first, rejects with the error of the file system,
    // as readSync throws: the resource then holds it as its error (soft.ts audit B06)
    async createReadStream(uri: URI): Promise<ReadableStream<Uint8Array> | null> {
        const fs = await getFS()
        const handle = await fs.promises.open(uriToFilePath(uri), "r")
        return readableNodeStreamToWebStream(handle.createReadStream())
    }

    // a stream to a temporary file in the folder of the file: closing it replaces the file, aborting
    // it removes the temporary file and leaves the file as it was. The file keeps its permissions.
    async createWriteStream(uri: URI): Promise<WritableStream<Uint8Array> | null> {
        const fs = await getFS()
        const { target, mode } = saveTarget(fs, uriToFilePath(uri))
        const temporary = temporaryPath(target)
        // opened first: a file that cannot be opened (a missing directory, a read-only folder)
        // rejects here, as writeSync throws
        const handle = await fs.promises.open(temporary, "wx", mode ?? 0o666)
        try {
            if (mode !== undefined) await handle.chmod(mode)
        } catch (err) {
            await handle.close()
            await fs.promises.rm(temporary, { force: true })
            throw err
        }
        let done = false
        return writableNodeStreamToWebStream(handle.createWriteStream(), {
            async commit() {
                done = true
                try {
                    await fs.promises.rename(temporary, target)
                } catch (err) {
                    await fs.promises.rm(temporary, { force: true })
                    throw err
                }
            },
            async discard() {
                if (done) return
                done = true
                await fs.promises.rm(temporary, { force: true })
            }
        })
    }

    // a file that cannot be read, a missing one first, throws the error of the file system
    readSync(uri: URI): Uint8Array | null {
        return getFSSync().readFileSync(uriToFilePath(uri))
    }

    // written to a temporary file in the folder of the file, which then replaces it: a failed write
    // leaves the file as it was. The file keeps its permissions.
    writeSync(uri: URI, b: Uint8Array): void {
        const fs = getFSSync()
        const { target, mode } = saveTarget(fs, uriToFilePath(uri))
        const temporary = temporaryPath(target)
        try {
            fs.writeFileSync(temporary, b, { flag: "wx", mode: mode ?? 0o666 })
            if (mode !== undefined) fs.chmodSync(temporary, mode)
            fs.renameSync(temporary, target)
        } catch (err) {
            fs.rmSync(temporary, { force: true })
            throw err
        }
    }
}

getURIConverterRegistry().getURIHandlers().add(new FileURIHandler())
