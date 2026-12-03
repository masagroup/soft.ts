// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

// above the about 125 000 arguments a spread into a call accepts
export const SIZE = 200000

export function range(n: number): number[] {
    return Array.from({ length: n }, (_, i) => i)
}
