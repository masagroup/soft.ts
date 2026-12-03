// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EClass } from "./internal.js"

// ecorePackageReady tells that the ecore package is built: getEcorePackage sets it once the package
// is initialized. While it builds, a class of the package can't be read: getEcorePackage would
// build the package again.
let ecorePackageReady = false

export function setEcorePackageReady(): void {
    ecorePackageReady = true
}

// isEcorePackageReady tells that the ecore package is built: the classes of its objects can be read
export function isEcorePackageReady(): boolean {
    return ecorePackageReady
}

// ecoreClassWhenBuilt returns the class class returns, null while the ecore package builds. The
// setters of the ecore package give the class declaring an opposite to eInverseAdd / eInverseRemove
// of the other end (see EObjectInternal.eInverseAdd), and they run while the package builds: null
// then, the id is unchanged, which is right for the objects of the ecore package (none of its
// classes inherits a feature from a super type other than its first one).
export function ecoreClassWhenBuilt(eClass: () => EClass): EClass | null {
    return ecorePackageReady ? eClass() : null
}
