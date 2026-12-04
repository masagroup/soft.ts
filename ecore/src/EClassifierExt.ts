// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EClassifierImpl, EPackageExt } from "./internal.js"

export class EClassifierExt extends EClassifierImpl {
    protected initClassifierID(): number {
        const ePackage = this.getEPackage()
        return ePackage != null ? ePackage.getEClassifiers().indexOf(this) : -1
    }

    getDefaultValue(): any {
        return null
    }

    getInstanceTypeName(): string {
        return this.getInstanceClassName()
    }

    setInstanceTypeName(newInstanceTypeName: string) {
        this.setInstanceClassName(newInstanceTypeName)
    }

    // setName sets the name and drops the classifier map of the package, as EMF's
    // EClassifierImpl.setName: the package found the classifier by its old name
    setName(newName: string): void {
        super.setName(newName)
        const ePackage = this.getEPackage()
        if (ePackage instanceof EPackageExt) {
            ePackage._nameToClassifier = null
        }
    }
}
