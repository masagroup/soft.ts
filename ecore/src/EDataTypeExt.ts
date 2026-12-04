// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EcoreConstants, EDataType, EDataTypeImpl, EventType, Notification } from "./internal.js"

export function isEDataType(e: any): e is EDataType {
    return typeof e === "object" && e !== null && "isSerializable" in e
}

export interface EDataTypeInternal extends EDataType {
    getDefaultValue(): any
    setDefaultValue(newDefaultValue: any): void
}

// getDataTypeInstanceTypeName returns the instance type name of eDataType: the one of its GenTS or
// GenGo annotation, else its own
export function getDataTypeInstanceTypeName(eDataType: EDataType): string {
    const eAnnotation =
        eDataType.getEAnnotation("http://net.masagroup/soft/2020/GenTS") || eDataType.getEAnnotation("http://net.masagroup/soft/2019/GenGo")
    if (eAnnotation != null) {
        const typeName = eAnnotation.getDetails().getValue("instanceTypeName")
        if (typeName) {
            return typeName
        }
    }
    return eDataType.getInstanceTypeName() || ""
}

// zeroValue returns the zero value of the primitive instance type typeName (a TS, Java or go
// primitive), in the representation EFactoryExt.createFromString gives, as EMF EDataTypeImpl
// getDefaultValue: null for any other type, a Java wrapper (java.lang.Integer...) too. A string
// has the empty string, as soft.go and the generated code, whose string features are never null:
// EMF gives it null.
function zeroValue(typeName: string): any {
    switch (typeName) {
        case "number":
        case "float64":
        case "double":
        case "float32":
        case "float":
        case "int":
        case "int32":
        case "int16":
        case "short":
        case "int8":
        case "uint":
        case "uint32":
        case "uint16":
        case "uint8":
        case "byte":
        case "char":
        case "rune":
            return 0
        case "uint64":
        case "int64":
        case "long":
        case "bigint":
        case "BigInt":
            return 0n
        case "boolean":
        case "bool":
            return false
        case "string":
        case "java.lang.String":
            return ""
    }
    return null
}

export class EDataTypeExt extends EDataTypeImpl implements EDataTypeInternal {
    private _defaultValue: any = null
    private _defaultValueIsSet = false

    // getDefaultValue returns the default value set, else the zero value of a primitive instance
    // type, as EMF: a data type of a primitive type loaded from an .ecore has a default value too
    getDefaultValue(): any {
        return this._defaultValueIsSet ? this._defaultValue : zeroValue(getDataTypeInstanceTypeName(this))
    }

    setDefaultValue(newDefaultValue: any): void {
        const oldDefaultValue = this._defaultValue
        this._defaultValue = newDefaultValue
        this._defaultValueIsSet = true
        if (this.eNotificationRequired()) {
            this.eNotify(new Notification(this, EventType.SET, EcoreConstants.EDATA_TYPE__DEFAULT_VALUE, oldDefaultValue, newDefaultValue))
        }
    }
}
