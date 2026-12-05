// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import fs from "fs"
import os from "os"
import path from "path"
import { Err } from "ts-results-es"
import { describe, expect, test } from "vitest"
import { createFileURI, EEncoder, EResourceSetImpl, FileURIHandler, getEcoreFactory, getURIConverterRegistry, URI } from "./internal.js"

describe("FileURIHandler", () => {
    const uriHandler = getURIConverterRegistry().getURIHandler(new URI({ scheme: "file" }))!
    expect(uriHandler).toBeDefined()

    test("canHandle", () => {
        expect(uriHandler.canHandle(new URI("file://test"))).toBeTruthy()
        expect(uriHandler.canHandle(new URI("http://test"))).toBeFalsy()
        expect(uriHandler.canHandle(new URI("testdata/test"))).toBeTruthy()
    })

    test("createReadStream-Absolute", () => {
        const uri = new URI("file:///" + __dirname + "/../testdata/read-stream.txt")
        const s = uriHandler.createReadStream(uri)
        expect(s).not.toBeNull()
    })

    test("createReadStream-Relative", () => {
        const uri = new URI("testdata/read-stream.txt")
        const s = uriHandler.createReadStream(uri)
        expect(s).not.toBeNull()
    })

    test("createWriteStream-Absolute", async () => {
        const uri = new URI("file:///" + __dirname + "/../testdata/write-stream.txt")
        const s = await uriHandler.createWriteStream(uri)
        expect(s).not.toBeNull()
        await s!.abort()
    })

    test("createWriteStream-Relative", async () => {
        const uri = new URI("testdata/write-stream.txt")
        const s = await uriHandler.createWriteStream(uri)
        expect(s).not.toBeNull()
        await s!.abort()
    })
})

// a save writes a temporary file in the folder of the file, which replaces the file once complete:
// a failed save leaves the previous file in place (soft.go #279)
describe("FileURIHandler atomic save", () => {
    function withDir(f: (dir: string) => Promise<void> | void) {
        return async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-"))
            try {
                await f(dir)
            } finally {
                fs.rmSync(dir, { recursive: true, force: true })
            }
        }
    }

    function newPackageResource(file: string) {
        const r = new EResourceSetImpl().createResource(createFileURI(file)!)
        const p = getEcoreFactory().createEPackage()
        p.setName("p")
        p.setNsURI("http://p")
        r.eContents().add(p)
        return r
    }

    const handler = new FileURIHandler()
    const bytes = (s: string) => new TextEncoder().encode(s)

    test(
        "close replaces the file, abort leaves it",
        withDir(async (dir) => {
            const file = path.join(dir, "f.txt")
            fs.writeFileSync(file, "previous")
            const aborted = (await handler.createWriteStream(createFileURI(file)!))!
            const writer = aborted.getWriter()
            await writer.write(bytes("partial"))
            await writer.abort()
            expect(fs.readFileSync(file, "utf8")).toBe("previous")
            expect(fs.readdirSync(dir)).toEqual(["f.txt"])

            const closed = (await handler.createWriteStream(createFileURI(file)!))!
            const w = closed.getWriter()
            await w.write(bytes("next"))
            expect(fs.readFileSync(file, "utf8")).toBe("previous")
            await w.close()
            expect(fs.readFileSync(file, "utf8")).toBe("next")
            expect(fs.readdirSync(dir)).toEqual(["f.txt"])
        })
    )

    test(
        "a save with no codec leaves the file",
        withDir(async (dir) => {
            const file = path.join(dir, "p.unknownext")
            fs.writeFileSync(file, "precious")
            await expect(newPackageResource(file).save()).rejects.toThrow(/Unable to find codec/)
            expect(() => newPackageResource(file).saveSync()).toThrow(/Unable to find codec/)
            expect(fs.readFileSync(file, "utf8")).toBe("precious")
            expect(fs.readdirSync(dir)).toEqual(["p.unknownext"])
        })
    )

    test(
        "a failed encoding leaves the file",
        withDir(async (dir) => {
            const file = path.join(dir, "p.failing")
            fs.writeFileSync(file, "precious")
            const r = newPackageResource(file)
            // a codec whose encoder fails
            const failure = new Error("encoding failed")
            const encoder = {
                encode: () => Err(failure),
                encodeAsync: () => Promise.reject(failure)
            } as unknown as EEncoder
            r.eResourceSet()!
                .getCodecRegistry()
                .getExtensionToCodecMap()
                .set("failing", { newEncoder: () => encoder, newDecoder: () => null })
            await expect(r.save()).rejects.toThrow("encoding failed")
            r.saveSync()
            expect(r.getErrors().size()).toBeGreaterThan(0)
            expect(fs.readFileSync(file, "utf8")).toBe("precious")
            expect(fs.readdirSync(dir)).toEqual(["p.failing"])
        })
    )

    test(
        "writeSync replaces the file",
        withDir((dir) => {
            const file = path.join(dir, "f.txt")
            fs.writeFileSync(file, "previous")
            handler.writeSync(createFileURI(file)!, bytes("next"))
            expect(fs.readFileSync(file, "utf8")).toBe("next")
            expect(fs.readdirSync(dir)).toEqual(["f.txt"])
        })
    )

    test(
        "a folder is not replaced",
        withDir(async (dir) => {
            const folder = path.join(dir, "folder")
            fs.mkdirSync(folder)
            expect(() => handler.writeSync(createFileURI(folder)!, bytes("x"))).toThrow(/not a regular file/)
            await expect(handler.createWriteStream(createFileURI(folder)!)).rejects.toThrow(/not a regular file/)
            expect(fs.statSync(folder).isDirectory()).toBe(true)
            expect(fs.readdirSync(dir)).toEqual(["folder"])
        })
    )

    // permissions and symbolic links are POSIX matters
    test.skipIf(process.platform == "win32")(
        "the file keeps its permissions",
        withDir(async (dir) => {
            const file = path.join(dir, "f.txt")
            fs.writeFileSync(file, "previous")
            fs.chmodSync(file, 0o640)
            await newPackageResource(file.replace(/\.txt$/, ".ecore")).save()
            handler.writeSync(createFileURI(file)!, bytes("next"))
            expect(fs.statSync(file).mode & 0o777).toBe(0o640)
            const s = (await handler.createWriteStream(createFileURI(file)!))!
            await s.close()
            expect(fs.statSync(file).mode & 0o777).toBe(0o640)
        })
    )

    test.skipIf(process.platform == "win32")(
        "a symbolic link is followed",
        withDir(async (dir) => {
            const file = path.join(dir, "f.ecore")
            const link = path.join(dir, "link.ecore")
            fs.writeFileSync(file, "previous")
            fs.symlinkSync(file, link)
            await newPackageResource(link).save()
            expect(fs.lstatSync(link).isSymbolicLink()).toBe(true)
            expect(fs.readFileSync(file, "utf8")).toContain(`nsURI="http://p"`)
        })
    )
})

describe("FileURIHandler save", () => {
    function newPackageResource(file: string) {
        const rs = new EResourceSetImpl()
        const r = rs.createResource(createFileURI(file)!)
        const p = getEcoreFactory().createEPackage()
        p.setName("p")
        p.setNsURI("http://p")
        r.eContents().add(p)
        return r
    }

    test("writes the file", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-"))
        try {
            const file = path.join(dir, "p.ecore")
            await newPackageResource(file).save()
            expect(fs.readFileSync(file).toString()).toContain(`nsURI="http://p"`)
        } finally {
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })

    test("rejects with the error of a file it cannot open", async () => {
        // a missing directory: the error is the one of the open, not an uncaught exception
        const file = path.join(os.tmpdir(), "ecore-missing-" + Date.now(), "p.ecore")
        await expect(newPackageResource(file).save()).rejects.toThrow(/ENOENT/)
    })
})

describe("FileURIHandler sync", () => {
    test("readSync and writeSync without awaiting", () => {
        // the file system is loaded synchronously: no await is needed before a synchronous call
        const handler = new FileURIHandler()
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-"))
        try {
            const uri = createFileURI(path.join(dir, "my file.txt"))!
            handler.writeSync(uri, new Uint8Array([1, 2, 3]))
            expect(Array.from(handler.readSync(uri)!)).toEqual([1, 2, 3])
            expect(() => handler.readSync(createFileURI(path.join(dir, "missing.txt"))!)).toThrow(/ENOENT/)
        } finally {
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })

    test("registered", () => {
        const handlers = getURIConverterRegistry().getURIHandlers().toArray()
        expect(handlers.some((h) => h instanceof FileURIHandler)).toBeTruthy()
    })
})

// a missing file: the load throws the error of the file system and the resource holds it as its
// error, loaded, so that a later lookup does not read the file again (soft.ts audit B06)
describe("a missing file", () => {
    const missing = createFileURI(path.join(os.tmpdir(), "ecore-missing-" + Date.now() + ".xml"))!

    test("the handler throws", async () => {
        const handler = new FileURIHandler()
        await expect(handler.createReadStream(missing)).rejects.toThrow(/ENOENT/)
        expect(() => handler.readSync(missing)).toThrow(/ENOENT/)
    })

    test("loaded on demand", () => {
        const rs = new EResourceSetImpl()
        expect(() => rs.getResource(missing, true)).toThrow(/ENOENT/)
        const r = rs.getResource(missing, false)!
        expect(r.isLoaded()).toBe(true)
        expect(r.getErrors().size()).toBe(1)
        expect(r.getErrors().get(0).message).toMatch(/Unable to create reader .*ENOENT/)
        // loaded: the file is not read again
        expect(rs.getResource(missing, true)).toBe(r)
    })

    test("loaded on demand, asynchronously", async () => {
        const rs = new EResourceSetImpl()
        await expect(rs.getResourceAsync(missing, true)).rejects.toThrow(/ENOENT/)
        const r = rs.getResource(missing, false)!
        expect(r.isLoaded()).toBe(true)
        expect(r.getErrors().get(0).message).toMatch(/Unable to create reader .*ENOENT/)
        await expect(rs.getResourceAsync(missing, true)).resolves.toBe(r)
    })
})
