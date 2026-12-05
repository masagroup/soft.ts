// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

// check-package installs the package in an empty project and loads it as a consumer would: with
// require and with import, which resolve the cjs and the esm builds through the exports of
// package.json. It also checks that the license and the readme are packed (soft.ts audit D20).
//
// It then bundles the package for a browser with vite, and runs the bundle in a context that has
// the globals of a browser and none of node (no process, require, Buffer or node modules): the
// package must load there and save and load a resource in memory.
//
// usage: node scripts/check-package.mjs [--no-browser] [<tarball>]
// without a tarball, it packs the package folder, which must be built. --no-browser skips the
// browser check, for a node that vite does not support.
import { execFileSync, execSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import vm from "node:vm"

// npm runs through a shell, as it is a script on windows: the arguments are quoted, they hold paths
const npm = (args, cwd) =>
    execSync(["npm", ...args.map((a) => `"${a}"`)].join(" "), { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
const node = (args, cwd) => execFileSync(process.execPath, args, { cwd, stdio: "inherit" })

// browserEntry builds an ecore package, saves it as xmi in memory and loads it back
const browserEntry = `import * as ecore from "@masagroup/ecore"
const factory = ecore.getEcoreFactory()
const p = factory.createEPackage()
p.setName("p")
p.setNsURI("http://p")
p.setNsPrefix("p")
const c = factory.createEClass()
c.setName("C")
p.getEClassifiers().add(c)
const saved = new ecore.EResourceSetImpl().createResource(new ecore.URI("p.ecore"))
saved.eContents().add(p)
const loaded = new ecore.EResourceSetImpl().createResource(new ecore.URI("q.ecore"))
loaded.loadFromString(saved.saveToString())
globalThis.result = loaded.eContents().get(0).getEClassifiers().get(0).getName()
`

// browserGlobals are the globals of a browser that the bundle may use, taken from node
const browserGlobals = [
    "console",
    "crypto",
    "setTimeout",
    "clearTimeout",
    "setInterval",
    "clearInterval",
    "queueMicrotask",
    "structuredClone",
    "TextDecoder",
    "TextEncoder",
    "URL",
    "URLSearchParams",
    "ReadableStream",
    "WritableStream",
    "TransformStream",
    "Blob",
    "atob",
    "btoa"
]

async function checkBrowser(project) {
    const { build } = await import("vite")
    writeFileSync(join(project, "browser.js"), browserEntry)
    const outDir = join(project, "out")
    await build({
        root: project,
        configFile: false,
        logLevel: "error",
        build: {
            outDir,
            minify: false,
            lib: { entry: join(project, "browser.js"), formats: ["iife"], name: "check", fileName: () => "browser.js" }
        }
    })
    const files = readdirSync(outDir)
    if (files.length != 1) {
        throw new Error(`the browser bundle is split: ${files}`)
    }
    const context = { window: undefined, self: undefined }
    for (const name of browserGlobals) {
        context[name] = globalThis[name]
    }
    context.window = context.self = context
    vm.createContext(context)
    vm.runInContext(readFileSync(join(outDir, files[0]), "utf8"), context)
    if (context.result !== "C") {
        throw new Error(`the browser bundle gave ${context.result}, not C`)
    }
    console.log("@masagroup/ecore bundles for a browser and runs without node")
}

const args = process.argv.slice(2)
const browser = !args.includes("--no-browser")
const dir = mkdtempSync(join(tmpdir(), "ecore-package-"))
try {
    let tarball = args.find((a) => !a.startsWith("--"))
    if (tarball) {
        tarball = resolve(tarball)
    } else {
        const name = npm(["pack", "--silent", "--pack-destination", dir]).trim().split("\n").pop()
        tarball = join(dir, name)
    }
    const project = join(dir, "project")
    mkdirSync(project)
    writeFileSync(join(project, "package.json"), JSON.stringify({ name: "consumer", private: true }))
    npm(["install", "--no-fund", "--no-audit", "--loglevel=error", tarball], project)

    const installed = join(project, "node_modules", "@masagroup", "ecore")
    for (const file of ["LICENSE", "README.md", "package.json"]) {
        if (!existsSync(join(installed, file))) {
            throw new Error(`${file} is not packed`)
        }
    }
    // each build must load and give a working URI class
    const check = `if (new ecore.URI("file:///a/b.xml").path !== "/a/b.xml") throw new Error("bad URI")`
    writeFileSync(join(project, "check.cjs"), `const ecore = require("@masagroup/ecore")\n${check}\n`)
    writeFileSync(join(project, "check.mjs"), `import * as ecore from "@masagroup/ecore"\n${check}\n`)
    node(["check.cjs"], project)
    node(["check.mjs"], project)
    console.log(`@masagroup/ecore loads with require and import on node ${process.version}`)

    if (browser) {
        await checkBrowser(project)
    }
} finally {
    rmSync(dir, { recursive: true, force: true })
}
