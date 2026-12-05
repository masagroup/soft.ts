// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EDiagnostic } from "./internal.js"

// EDiagnosticImpl is an Error: it is what a failed decode or encode rejects with, and what a Result
// of a decoder carries as its error, so it has a stack and prints as "EDiagnostic: <message>"
// (soft.ts audit B14)
export class EDiagnosticImpl extends Error implements EDiagnostic {
    readonly location: string
    readonly line: number
    readonly column: number

    constructor(message: string, location: string, line: number, column: number) {
        super(message)
        this.location = location
        this.line = line
        this.column = column
    }

    // a getter, not an own property, so that a subclass names itself with its own getter
    get name(): string {
        return "EDiagnostic"
    }
}
