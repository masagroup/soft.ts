// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { AbstractNotification, ENotifier, EObject, EStructuralFeature, EventType } from "./internal.js"

export class Notification extends AbstractNotification {
    private _object: EObject
    private _feature: EStructuralFeature | null
    private _featureID: number

    constructor(
        object: EObject,
        eventType: EventType,
        feature: EStructuralFeature | number,
        oldValue: any,
        newValue: any,
        position: number = -1
    ) {
        super(eventType, oldValue, newValue, position)
        this._object = object
        if (typeof feature === "number") {
            this._featureID = feature
            this._feature = null
        } else {
            this._featureID = -1
            this._feature = feature
        }
    }

    getFeature(): EStructuralFeature | null {
        if (this._feature != null) return this._feature
        else return this._object.eClass().getEStructuralFeature(this._featureID)
    }

    getFeatureID(): number {
        if (this._featureID != -1) return this._featureID
        if (this._feature != null) {
            // the id of the feature in the class of the notifier, which differs from its id in its
            // declaring class under multiple inheritance
            const featureID = this._object?.eClass()?.getFeatureID(this._feature) ?? -1
            return featureID != -1 ? featureID : this._feature.getFeatureID()
        }
        return -1
    }

    getNotifier(): ENotifier {
        return this._object
    }
}
