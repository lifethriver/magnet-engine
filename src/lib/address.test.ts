import { describe, expect, it } from "vitest";
import { doctorAddress, readerAddress } from "./address";

describe("doctorAddress", () => {
  it("uses Dr. and the last name when the name carries a doctor's credential", () => {
    expect(doctorAddress("Dana Brooks, DO", "Dermatologist")).toBe("Dr. Brooks");
    expect(doctorAddress("Dr. Jane Smith MD FACS", null)).toBe("Dr. Smith");
    expect(doctorAddress("Robert Lee, D.D.S.", null)).toBe("Dr. Lee");
    expect(doctorAddress("Sam Ortiz DC", null)).toBe("Dr. Ortiz");
  });

  it("uses the headline role when the name has no credential", () => {
    expect(doctorAddress("Maria Rivera", "Board-certified dermatologist | Owner, Glow Skin")).toBe("Dr. Rivera");
    expect(doctorAddress("Tom Baker", "Chiropractor and owner at Baker Spine")).toBe("Dr. Baker");
    expect(doctorAddress("Ann Cole", "MD | Aesthetic medicine")).toBe("Dr. Cole");
  });

  it("does not call staff or look-alike names doctors", () => {
    expect(doctorAddress("Kim Park", "Office Manager for a plastic surgeon")).toBeNull();
    expect(doctorAddress("Jess Long", "Nurse injector at Glow Med Spa")).toBeNull();
    expect(doctorAddress("Anh Do", "Marketing consultant")).toBeNull();
    expect(doctorAddress("Chris Hall", "Realtor in Washington, DC")).toBeNull();
    expect(doctorAddress("Pat Green", "Executive coach")).toBeNull();
    expect(doctorAddress(null, "Dentist")).toBeNull();
  });

  it("keeps a credential-shaped last name when it isn't written in capitals", () => {
    expect(doctorAddress("Anh Do", "Dentist at Bright Smiles")).toBe("Dr. Do");
  });
});

describe("readerAddress", () => {
  it("prefers the doctor form, then the model's first name", () => {
    expect(readerAddress("Dana Brooks", "Dana Brooks, DO", "Dermatologist")).toBe("Dr. Brooks");
    expect(readerAddress("Dr. Maria Rivera", "Maria Rivera", "Practice owner")).toBe("Dr. Rivera");
    expect(readerAddress("Pat Green", "Pat Green", "Executive coach")).toBe("Pat");
    expect(readerAddress(null, null, null)).toBeNull();
  });
});
