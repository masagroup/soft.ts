// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EClass, EcoreConstants, EReference, EReferenceImpl, EStructuralFeature, isEClass } from "./internal.js"

export function isEReference(s: any): s is EReference {
    return typeof s === "object" && s !== null && "getEReferenceType" in s
}

export function isContainer(feature: EStructuralFeature): boolean {
    return isEReference(feature) && feature.getEOpposite() != null && feature.getEOpposite()!.isContainment()
}

export function isBidirectional(feature: EStructuralFeature): boolean {
    return isEReference(feature) && feature.getEOpposite() != null
}

export function isContains(feature: EStructuralFeature): boolean {
    return isEReference(feature) && feature.isContainment()
}

export function isProxy(feature: EStructuralFeature): boolean {
    return isEReference(feature) ? feature.isResolveProxies() : false
}

export class EReferenceExt extends EReferenceImpl {
    constructor() {
        super()
    }

    // setContainment sets whether the reference is a containment and invalidates the caches of the
    // containing class, as EMF EReferenceImpl.setContainment: the class kept the reference in its
    // cross references (soft.go audit C04)
    setContainment(newContainment: boolean): void {
        super.setContainment(newContainment)
        this.setClassModified(EcoreConstants.ECLASS__EREFERENCES)
    }

    isContainer(): boolean {
        return this.getEOpposite() != null && this.getEOpposite()!.isContainment()
    }

    // get the value of eReferenceType
    // getEReferenceType returns null when the type is not a class (EReference declares EClass)
    getEReferenceType(): EClass {
        const eType = this.getEType()
        return isEClass(eType) ? eType : null!
    }

    // getEReferenceTypeAsync resolves the type as getETypeAsync: the generated default threw (soft.ts
    // audit D10)
    async getEReferenceTypeAsync(): Promise<EClass> {
        const eType = await this.getETypeAsync()
        return isEClass(eType) ? eType : null!
    }

    // get the basic value of eReferenceType with no proxy resolution
    basicGetEReferenceType(): EClass {
        const eType = this.basicGetEType()
        return isEClass(eType) ? eType : null!
    }
}
