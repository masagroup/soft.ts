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
// usage: node scripts/check-package.mjs [<tarball>]
// without a tarball, it packs the package folder, which must be built.
import { execFileSync, execSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

// npm runs through a shell, as it is a script on windows: the arguments are quoted, they hold paths
const npm = (args, cwd) =>
    execSync(["npm", ...args.map((a) => `"${a}"`)].join(" "), { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
const node = (args, cwd) => execFileSync(process.execPath, args, { cwd, stdio: "inherit" })

const dir = mkdtempSync(join(tmpdir(), "ecore-package-"))
try {
    let tarball = process.argv[2] ? resolve(process.argv[2]) : ""
    if (!tarball) {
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
} finally {
    rmSync(dir, { recursive: true, force: true })
}
