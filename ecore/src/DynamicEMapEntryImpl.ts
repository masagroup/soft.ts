// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { DynamicEObjectImpl, EClass, EMapEntry, EStructuralFeature } from "./internal.js"

// DynamicEMapEntryImpl is the entry of a map whose entry class is dynamic (isMapEntry), as soft.go
// DynamicEMapEntryImpl: its key and value are its features key and value
export class DynamicEMapEntryImpl<K = any, V = any> extends DynamicEObjectImpl implements EMapEntry<K, V> {
    private _keyFeature: EStructuralFeature | null = null
    private _valueFeature: EStructuralFeature | null = null

    setEClass(clz: EClass) {
        super.setEClass(clz)
        this._keyFeature = clz.getEStructuralFeatureFromName("key")
        this._valueFeature = clz.getEStructuralFeatureFromName("value")
    }

    getKey(): K {
        return this.eGet(this._keyFeature!)
    }

    setKey(key: K): void {
        this.eSet(this._keyFeature!, key)
    }

    getValue(): V {
        return this.eGet(this._valueFeature!)
    }

    setValue(value: V): void {
        this.eSet(this._valueFeature!, value)
    }
}
