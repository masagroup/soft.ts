// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    EClass,
    EClassModifiable,
    EcoreConstants,
    EDataType,
    EFactory,
    EStructuralFeature,
    EStructuralFeatureImpl,
    isEClass,
    isEDataType
} from "./internal.js"

export class EStructuralFeatureExt extends EStructuralFeatureImpl {
    private _defaultValue: any
    private _defaultValueFactory: EFactory | null = null
    // the data type the default value was created for: a new type creates it again, which EMF and
    // soft.go do not, they key it by the factory only (soft.ts audit D11)
    private _defaultValueType: EDataType | null = null
    constructor() {
        super()
    }

    // setName sets the name and invalidates the caches of the containing class, as EMF
    // EStructuralFeatureImpl.setName: the class found the feature by its old name (soft.go audit C04)
    setName(newName: string): void {
        super.setName(newName)
        this.setClassModified(EcoreConstants.ECLASS__ESTRUCTURAL_FEATURES)
    }

    // setClassModified invalidates the values of the containing class derived from featureID
    protected setClassModified(featureID: number): void {
        const eClass = this.getEContainingClass() as unknown as EClassModifiable | null
        if (eClass && typeof eClass.setModified === "function") {
            eClass.setModified(featureID)
        }
    }

    // get the value of defaultValue
    getDefaultValue(): any {
        const eType = this.getEType()
        const defaultValueLiteral = this.getDefaultValueLiteral()
        if (eType && defaultValueLiteral.length == 0) {
            if (this.isMany()) {
                return null
            } else {
                return eType.getDefaultValue()
            }
        } else if (isEDataType(eType)) {
            const factory = eType.getEPackage()?.getEFactoryInstance()
            if (factory && (factory != this._defaultValueFactory || eType != this._defaultValueType)) {
                if (eType.isSerializable()) {
                    try {
                        this._defaultValue = factory.createFromString(eType, defaultValueLiteral)
                    } catch {
                        // an invalid literal gives the default of the data type, once
                        this._defaultValue = eType.getDefaultValue()
                    }
                }
                this._defaultValueFactory = factory
                this._defaultValueType = eType
            }
            return this._defaultValue
        }
        return null
    }

    // setDefaultValue sets the default value through its literal, as soft.go and EMF: the generated
    // setter it called throws (soft.ts audit D02). A null value clears the literal.
    setDefaultValue(newDefaultValue: any) {
        const eType = this.getEType()
        if (isEDataType(eType)) {
            let literal = ""
            if (newDefaultValue !== null && newDefaultValue !== undefined) {
                const factory = eType.getEPackage()?.getEFactoryInstance()
                if (!factory) {
                    throw new Error(`Cannot serialize value: the data type '${eType.getName()}' has no package`)
                }
                literal = factory.convertToString(eType, newDefaultValue)
            }
            this.setDefaultValueLiteral(literal)
        } else {
            throw new Error("Cannot serialize value to object without an EDataType eType")
        }
    }

    // set the value of defaultValueLiteral
    setDefaultValueLiteral(newDefaultValueLiteral: string) {
        this._defaultValueFactory = null // reset default value
        super.setDefaultValueLiteral(newDefaultValueLiteral)
    }

    // set the value of featureID
    setFeatureID(newFeatureID: number) {
        this._featureID = newFeatureID
    }
}

// isMapEntry reports whether eClass is the class of the entries of a map, as soft.go IsMapEntry: its
// instance type is java.util.Map.Entry, java.util.Map$Entry or the EMapEntry of this package, and it
// has the features key and value
export function isMapEntry(eClass: EClass): boolean {
    const instanceTypeName = eClass.getInstanceTypeName()
    return (
        (instanceTypeName == "java.util.Map.Entry" ||
            instanceTypeName == "java.util.Map$Entry" ||
            instanceTypeName == "@masagroup/ecore/EMapEntry") &&
        eClass.getEStructuralFeatureFromName("key") != null &&
        eClass.getEStructuralFeatureFromName("value") != null
    )
}

// isMapType reports whether feature is a map: its type is a map entry class (isMapEntry)
export function isMapType(feature: EStructuralFeature): boolean {
    const eType = feature.getEType()
    return isEClass(eType) && isMapEntry(eType)
}

export function isEStructuralFeature(o: any): o is EStructuralFeature {
    return typeof o === "object" && o !== null && "getFeatureID" in o
}
