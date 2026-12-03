// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EClass, EList, ENotificationChain, EObject, EResource, EStructuralFeature, URI } from "./internal.js"

// NIL is the value a single-valued feature set to null keeps in the EDynamicProperties that tell it
// from an unset feature (EMF DynamicValueHolder.NIL): an unsettable feature, or an attribute whose
// default value is not null. AbstractEObject gives it to the dynamic properties that keep it
// (eDynamicKeepsNil), DynamicEObjectImpl; the store-backed ones get null, and their store tells
// whether the feature is set.
export const NIL: unique symbol = Symbol("NIL")

export interface EDynamicProperties {
    eDynamicGet(dynamicFeatureID: number): any
    eDynamicSet(dynamicFeatureID: number, newValue: any): void
    eDynamicUnset(dynamicFeatureID: number): void
    eDynamicIsSet?(dynamicFeatureID: number): boolean
    // eDynamicKeepsNil returns true when the properties keep NIL, the value of a feature set to null
    eDynamicKeepsNil?(): boolean
}

export interface EObjectInternal extends EObject {
    eStaticClass(): EClass

    eDynamicProperties(): EDynamicProperties | null

    eInternalResource(): EResource | null
    eInternalContainer(): EObject | null
    eInternalContainerFeatureID(): number
    eSetInternalContainer(container: EObject | null, containerFeatureID: number): void
    eSetInternalResource(resource: EResource | null): void
    eSetResource(resource: EResource | null, notifications: ENotificationChain | null): ENotificationChain | null

    // eInverseAdd and eInverseRemove receive the id of a feature in baseClass, as EMF: the receiver maps it to
    // its id in its own class with eDerivedFeatureID. baseClass null: featureID is already an id in the
    // class of the receiver, or a container id (EOPPOSITE_FEATURE_BASE - id).
    eInverseAdd(
        otherEnd: EObject,
        featureID: number,
        baseClass: EClass | null,
        notifications: ENotificationChain | null
    ): ENotificationChain | null
    eInverseRemove(
        otherEnd: EObject,
        featureID: number,
        baseClass: EClass | null,
        notifications: ENotificationChain | null
    ): ENotificationChain | null
    eBasicInverseAdd(otherEnd: EObject, featureID: number, notifications: ENotificationChain | null): ENotificationChain | null
    eBasicInverseRemove(otherEnd: EObject, featureID: number, notifications: ENotificationChain | null): ENotificationChain | null

    eDerivedFeatureID(container: EObject, featureID: number): number
    eDerivedOperationID(container: EObject, operationID: number): number

    eGetFromID(featureID: number, resolve: boolean, core: boolean): any
    eGetFromIDAsync(featureID: number, resolve: boolean, core: boolean): Promise<any>
    eSetFromID(featureID: number, newValue: any): void
    eUnsetFromID(featureID: number): void
    eIsSetFromID(featureID: number): boolean
    eInvokeFromID(operationID: number, args: EList<any>): any

    eObjectForFragmentSegment(fragment: string): EObject | null
    eURIFragmentSegment(feature: EStructuralFeature, o: EObject): string

    eProxyURI(): URI | null
    eSetProxyURI(uri: URI | null): void
    eResolveProxy(proxy: EObject): EObject
    eResolveProxyAsync(proxy: EObject): Promise<EObject>
}

export function isEObject(o: any): o is EObject {
    return typeof o === "object" && o !== null && "eClass" in o
}
export function isEObjectInternal(o: any): o is EObjectInternal {
    return typeof o === "object" && o !== null && isEObject(o) && "eStaticClass" in o
}
