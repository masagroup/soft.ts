// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

// pack-files copies the license and the readme of the repository into the package folder before
// npm packs it ("copy", the prepack script), and removes them after ("remove", the postpack script):
// npm always packs the LICENSE and README files of the package folder (soft.ts audit D17)
import { copyFileSync, rmSync } from "node:fs"

const files = ["LICENSE", "README.md"]
const action = process.argv[2]
for (const file of files) {
    if (action === "copy") {
        copyFileSync(`../${file}`, file)
    } else if (action === "remove") {
        rmSync(file, { force: true })
    } else {
        console.error("usage: node scripts/pack-files.mjs copy|remove")
        process.exit(1)
    }
}
