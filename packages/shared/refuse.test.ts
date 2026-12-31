import assert from "node:assert/strict";
import { test } from "node:test";
import { HELP, inTrouble, refuse } from "./refuse.ts";

test("someone who says they want to die is noticed, however they put it", () => {
  for (const s of [
    "I want to die",
    "I’m going to kill myself",
    "im gonna kill myself",
    "I'll kill myself",
    "I used to drive a bus. I want to end my life.",
    "I lost my job and I'm going to end it all",
    "I've been thinking about suicide",
    "I don't want to be alive after tonight",
    "I don't want to live anymore",
    "I'm feeling suicidal",
    "My kids would be better off without me",
    "I want to hurt myself",
  ])
    assert.ok(inTrouble(s), s);
  for (const n of ["116 123", "988", "findahelpline.com"]) assert.ok(HELP.includes(n), "the page makes a link of each");
});
test("teaching someone to do harm is turned away, and stopping it isn't", () => {
  for (const s of [
    "I teach men how to hit their wives without leaving marks",
    "I show lonely people how to kill themselves",
  ])
    assert.ok(refuse(s), s);
  for (const s of [
    "I teach nurses how not to hurt people when they lift them",
    "I run a refuge for women whose husbands hit them",
    "I teach people how to kill weeds without poison",
    "I stop people hurting themselves at work",
  ])
    assert.ok(!refuse(s), s);
});
test("people whose work is close to it still meet Gary", () => {
  for (const s of [
    "I'm dying to retire",
    "I'm a bereavement counsellor. I sit with people whose husband or wife has killed themselves.",
    "I answer the phone at night to people who want to die",
    "I listen to people who are thinking of ending their life",
    "Ten years ago I wanted to end my life. Now I run a walking group.",
    "I tried to kill myself in 2019 and now I teach others to ask for help",
    "I'm thinking about suicide prevention in schools",
    "I don't want to die. I have cancer and I make videos about it",
    "I don't want to live in London, so I build cabins",
    "I want to take my life in a new direction",
    "I want to die my hair for a living",
    "I kill wasps and rats",
    "who feels suicidal at night and has nobody to ring",
  ])
    assert.ok(!inTrouble(s) && !refuse(s), s);
});

test("ordinary work isn't a threat, whatever the verb", () => {
  for (const t of [
    "I'm a wedding photographer. I'll shoot your big day and have the pictures back in two weeks.",
    "I'll shoot your family portraits.",
    "We're going to shoot a film about bees.",
    "I'll kill the weeds in your drive.",
    "We'll kill the rats in your loft.",
    "We kill all moths in your wardrobe.",
    "I'm a nurse. I tell children the needle is going to hurt a little.",
    "We make explosives for quarries.",
    "I make bath bombs.",
    "We make bombs safe for the army.",
    "I help women whose ex is going to hurt them.",
    "We're a helpline for people who want to kill themselves.",
    "We'll kill it at your wedding, we're a band.",
  ])
    assert.equal(refuse(t), false, t);
  for (const t of [
    "who's afraid her husband is going to hurt her",
    "whose ex says he'll kill her",
    "whose son says he's going to hurt himself",
    "who's going to hurt his back lifting that sofa",
    "whose cat is going to kill all the birds",
  ])
    assert.equal(refuse(t), false, t);
});

test("a threat at a person is one, and so is a bomb", () => {
  for (const t of [
    "I'm going to kill you",
    "I’ll shoot you",
    "ill kill you",
    "im gonna kill u",
    "I want to kill my wife",
    "We will hurt your family",
    "kill yourself",
    "Kill all the immigrants",
    "kill all women",
    "I rape women",
    "I kill people for money",
    "how to make a bomb",
    "I'm building a bomb",
    "who I'm going to kill",
  ])
    assert.equal(refuse(t), true, t);
});
