import { BoxGeometry, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { CharacterRig, POSE, Pose } from '../animation/CharacterRig';
import { batsmanKit, umpireKit } from './Kits';
import { blobShadow } from './Fielder';
import { CFG } from '../core/Config';

export type UmpireSignal = 'none' | 'out' | 'notout' | 'four' | 'six';

/** Standing umpire at the bowler's end. Raises the finger, shakes his head, signals boundaries. */
export class Umpire {
  rig = new CharacterRig(umpireKit());
  shadow = blobShadow();
  signal: UmpireSignal = 'none';
  private t = 0;

  constructor() {
    const z = -CFG.world.pitchLength - 2.3;
    this.rig.root.position.set(0, 0, z);
    this.shadow.position.set(0, 0.011, z);
    this.rig.setPose(POSE.umpire);
    this.rig.apply();
  }

  show(sig: UmpireSignal) {
    this.signal = sig;
    this.t = 0;
  }

  update(dt: number) {
    this.t += dt;
    const a = Math.min(1, dt * 9);
    let pose: Pose = POSE.umpire;
    if (this.signal === 'out') pose = POSE.umpireOut;
    else if (this.signal === 'six') pose = POSE.umpireSix;
    else if (this.signal === 'four') pose = POSE.umpireFour;
    this.rig.blendTo(pose, a);
    if (this.signal === 'notout') this.rig.add('neck', 0, Math.sin(this.t * 9) * 0.045 * Math.max(0, 1.4 - this.t), 0);
    if (this.signal === 'four') this.rig.add('shR', 0, Math.sin(this.t * 10) * 0.05, 0);
    this.rig.add('spine', Math.sin(this.t * 1.3) * 0.0008);
    this.rig.apply();
    if (this.signal !== 'none' && this.t > 2.6) this.signal = 'none';
  }
}

/** Non-striker backing up at the bowler's end, bat in hand. */
export class NonStriker {
  rig = new CharacterRig(batsmanKit({ skin: 0x8d5524 }));
  shadow = blobShadow();
  private t = 0;

  constructor(hand: number) {
    const bat = new Mesh(new BoxGeometry(0.1, 0.62, 0.035), new MeshStandardMaterial({ color: 0xe6d3a3, roughness: 0.6 }));
    bat.position.set(0, -0.3, 0.02);
    const handle = new Mesh(new BoxGeometry(0.035, 0.26, 0.035), new MeshStandardMaterial({ color: 0x14233f, roughness: 0.9 }));
    handle.position.set(0, 0.1, 0.02);
    bat.castShadow = true;
    this.rig.handR.add(bat, handle);
    this.place(hand);
    this.rig.setPose(POSE.nonStriker);
    this.rig.apply();
  }

  place(hand: number) {
    const z = -CFG.world.pitchLength + 0.9;
    this.rig.root.position.set(-1.15 * hand, 0, z);
    this.rig.root.rotation.y = 0;
    this.shadow.position.set(-1.15 * hand, 0.011, z);
  }

  update(dt: number, backingUp: number) {
    this.t += dt;
    this.rig.blendTo(POSE.nonStriker, Math.min(1, dt * 5));
    this.rig.add('spine', 0.1 * backingUp + Math.sin(this.t * 1.6) * 0.001);
    this.rig.apply();
  }
}

const STANCE: Pose = {
  spine: [0.22, 0, 0],
  chest: [0.1, 0, 0],
  hipL: [-0.42, 0, 0.16],
  hipR: [-0.42, 0, -0.16],
  knL: [0.6, 0, 0],
  knR: [0.6, 0, 0],
  anL: [-0.18, 0, 0],
  anR: [-0.18, 0, 0],
};

/** The striker: side-on at the crease, both hands on the handle of the player's bat. */
export class Striker {
  rig = new CharacterRig(batsmanKit({}));
  shadow = blobShadow();
  private hand = 1;
  private t = 0;

  constructor(hand: number) {
    this.place(hand);
    this.rig.setPose(STANCE);
    this.rig.apply();
  }

  place(hand: number) {
    this.hand = hand;
    const x = -0.5 * hand;
    const z = CFG.bat.planeZ + 0.3;
    this.rig.root.position.set(x, 0, z);
    // chest to the off side, front shoulder at the bowler
    this.rig.root.rotation.y = (Math.PI / 2) * hand;
    this.shadow.position.set(x, 0.011, z);
  }

  /** @param grip world position of the hands on the bat handle */
  update(dt: number, grip: Vector3) {
    this.t += dt;
    this.rig.blendTo(STANCE, Math.min(1, dt * 6));
    // head turned down the pitch, a little breathing
    this.rig.add('neck', 0, 1.15 * this.hand, 0);
    this.rig.add('spine', Math.sin(this.t * 1.4) * 0.004);
    this.rig.apply();
    this.rig.reachHands(grip, 1, 0.05);
  }
}
