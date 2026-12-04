// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EOperation, EOperationImpl } from "./internal.js"

export class EOperationExt extends EOperationImpl {
    constructor() {
        super()
    }

    // isOverrideOf reports whether this operation overrides other: same name, other declared by a
    // super type of the class of this one, same parameter types. As soft.go IsOverrideOf: the
    // generated default threw, and with it EClass.getOverride (soft.ts audit D03)
    isOverrideOf(other: EOperation): boolean {
        const otherClass = other.getEContainingClass()
        const containingClass = this.getEContainingClass()
        if (!otherClass || !containingClass || other.getName() != this.getName() || !otherClass.isSuperTypeOf(containingClass)) {
            return false
        }
        const parameters = this.getEParameters()
        const otherParameters = other.getEParameters()
        if (parameters.size() != otherParameters.size()) {
            return false
        }
        for (let i = 0; i < parameters.size(); i++) {
            if (parameters.get(i).getEType() != otherParameters.get(i).getEType()) {
                return false
            }
        }
        return true
    }
}
