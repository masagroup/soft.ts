// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EList } from "./internal.js"

export interface EObjectList<E> extends EList<E> {
    getUnResolvedList(): EList<E>
}

export function isEObjectList<E>(l: any): l is EObjectList<E> {
    return typeof l === "object" && l !== null && "getUnResolvedList" in l
}

// EResolvingObjectList is an object list that replaces a proxy by an object resolved apart, as
// reading the proxy does: the inverse runs for a containment only, and a RESOLVE is notified.
export interface EResolvingObjectList<E> extends EObjectList<E> {
    // resolveAt replaces the proxy at index by resolved when proxy is still there, and returns
    // whether it did.
    resolveAt(index: number, proxy: E, resolved: E): boolean
}

export function isEResolvingObjectList<E>(l: any): l is EResolvingObjectList<E> {
    return isEObjectList(l) && "resolveAt" in l
}
