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
import { describe, expect, test } from "vitest"
import { createFileURI, EResourceSetImpl, FileURIHandler, getEcoreFactory, getURIConverterRegistry, URI } from "./internal.js"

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

    test("createWriteStream-Absolute", () => {
        const uri = new URI("file:///" + __dirname + "/../testdata/write-stream.txt")
        const s = uriHandler.createWriteStream(uri)
        expect(s).not.toBeNull()
    })

    test("createWriteStream-Relative", () => {
        const uri = new URI("testdata/write-stream.txt")
        const s = uriHandler.createWriteStream(uri)
        expect(s).not.toBeNull()
    })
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
            expect(handler.readSync(createFileURI(path.join(dir, "missing.txt"))!)).toBeNull()
        } finally {
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })

    test("registered", () => {
        const handlers = getURIConverterRegistry().getURIHandlers().toArray()
        expect(handlers.some((h) => h instanceof FileURIHandler)).toBeTruthy()
    })
})
