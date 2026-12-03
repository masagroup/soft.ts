// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    AbstractEAdapter,
    EClass,
    EList,
    ENotification,
    EObject,
    EObjectInternal,
    EResource,
    EventType,
    getEcoreFactory,
    getEcorePackage,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "../internal.js"

export class Recorder extends AbstractEAdapter {
    events: ENotification[] = []

    notifyChanged(notification: ENotification): void {
        if (notification.getEventType() != EventType.REMOVING_ADAPTER) {
            this.events.push(notification)
        }
    }

    eventTypes(): EventType[] {
        return this.events.map((n) => n.getEventType())
    }
}

export function record(notifier: EObject | EResource): Recorder {
    const recorder = new Recorder()
    notifier.eAdapters().add(recorder)
    return recorder
}

// a metamodel with
//  A.b (single) <-> B.as (many)
//  A.bs (many) <-> B.mas (many)
//  A.children (containment many of B), A.child (containment single of B)
//  A.refs (many of B, no opposite)
//  A.name, A.names (many) attributes
export function newMetaModel() {
    const f = getEcoreFactory()
    const p = f.createEPackage()
    p.setName("p")
    p.setNsURI("http://p")
    p.setNsPrefix("p")
    p.setEFactoryInstance(f.createEFactory())
    const A = f.createEClass()
    A.setName("A")
    const B = f.createEClass()
    B.setName("B")
    const newReference = (name: string, type: EClass, many: boolean, containment: boolean = false) => {
        const r = f.createEReference()
        r.setName(name)
        r.setEType(type)
        if (many) r.setUpperBound(UNBOUNDED_MULTIPLICITY)
        r.setContainment(containment)
        return r
    }
    const newAttribute = (name: string, many: boolean) => {
        const a = f.createEAttribute()
        a.setName(name)
        a.setEType(getEcorePackage().getEString())
        if (many) a.setUpperBound(UNBOUNDED_MULTIPLICITY)
        return a
    }
    const Ab = newReference("b", B, false)
    const Bas = newReference("as", A, true)
    Ab.setEOpposite(Bas)
    Bas.setEOpposite(Ab)
    const Abs = newReference("bs", B, true)
    const Bmas = newReference("mas", A, true)
    Abs.setEOpposite(Bmas)
    Bmas.setEOpposite(Abs)
    const Achildren = newReference("children", B, true, true)
    const Achild = newReference("child", B, false, true)
    const Arefs = newReference("refs", B, true)
    const Aname = newAttribute("name", false)
    const Anames = newAttribute("names", true)
    for (const feature of [Ab, Abs, Achildren, Achild, Arefs, Aname, Anames]) A.getEStructuralFeatures().add(feature)
    for (const feature of [Bas, Bmas]) B.getEStructuralFeatures().add(feature)
    p.getEClassifiers().add(A)
    p.getEClassifiers().add(B)
    const newA = () => p.getEFactoryInstance().create(A)
    const newB = () => p.getEFactoryInstance().create(B)
    return { A, B, Ab, Bas, Abs, Bmas, Achildren, Achild, Arefs, Aname, Anames, newA, newB }
}

export function list(o: EObject, feature: any): EList<EObject> {
    return o.eGet(feature) as EList<EObject>
}

// newProxy returns a proxy to o, contained in resource
export function newProxy(m: ReturnType<typeof newMetaModel>, resource: EResource, o: EObject): EObject {
    const proxy = m.newB() as EObject as EObjectInternal
    proxy.eSetProxyURI(new URI(resource.getURI()!.toString() + "#" + resource.getURIFragment(o)))
    return proxy
}
